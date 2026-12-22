import { ConsoleLogger, LogLevel } from '@nestjs/common';
import { LogController } from 'fastify';
import {
  serializeRequestForLog,
  type LoggedRequest,
} from '../common/security/request-log';
import type { IncomingMessage } from 'node:http';
import type { FastifyBaseLogger } from 'fastify';
import {
  clientRequestIdFromHeaders,
  currentClientRequestId,
  currentRequestId,
  genReqId,
} from './request-id';

/** JSON em produção (ou LOG_FORMAT=json); texto colorido no desenvolvimento. */
export function jsonLogsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const formato = env.LOG_FORMAT?.trim().toLowerCase();
  if (formato === 'json') return true;
  if (formato === 'text' || formato === 'pretty') return false;
  return env.NODE_ENV === 'production';
}

/**
 * Logger da aplicação. Em JSON, uma linha por evento com `time`, `level`, `context`,
 * `requestId` (nosso), `clientRequestId` (x-request-id recebido, se válido) e
 * `message`, no mesmo formato das linhas do Fastify (ver
 * fastifyLoggerOptions). Não recebe nem grava corpo de requisição: quem loga é
 * responsável por mandar só texto sem dado pessoal.
 */
export class AppLogger extends ConsoleLogger {
  constructor(json = jsonLogsEnabled()) {
    super({ json, colors: !json, compact: true });
  }

  protected printAsJson(
    message: unknown,
    options: {
      context: string;
      logLevel: LogLevel;
      writeStreamType?: 'stdout' | 'stderr';
      errorStack?: unknown;
    },
  ): void {
    const requestId = currentRequestId();
    const clientRequestId = currentClientRequestId();
    const evento = {
      time: new Date().toISOString(),
      level: options.logLevel,
      ...(options.context ? { context: options.context } : {}),
      ...(requestId ? { requestId } : {}),
      ...(clientRequestId ? { clientRequestId } : {}),
      message: message instanceof Error ? message.message : message,
      ...(options.errorStack ? { stack: options.errorStack } : {}),
    };
    let linha: string;
    try {
      linha = JSON.stringify(evento);
    } catch {
      // Objeto circular ou BigInt: ainda sai uma linha JSON válida.
      linha = JSON.stringify({ ...evento, message: String(message) });
    }
    process[options.writeStreamType ?? 'stdout'].write(`${linha}\n`);
  }

  protected formatContext(context: string): string {
    const requestId = currentRequestId();
    const base = super.formatContext(context);
    return requestId ? `${base}[${requestId.slice(0, 8)}] ` : base;
  }
}

type ChildArgs = Parameters<FastifyBaseLogger['child']>;

/**
 * Logger de cada requisição no Fastify: o x-request-id recebido, se opaco e curto,
 * entra em todas as linhas dela como `clientRequestId` (o `requestId` é o nosso).
 */
export function childLoggerFactory(
  logger: FastifyBaseLogger,
  bindings: ChildArgs[0],
  opts: ChildArgs[1],
  rawReq: Pick<IncomingMessage, 'headers'>,
): FastifyBaseLogger {
  const clientRequestId = clientRequestIdFromHeaders(rawReq);
  return logger.child(
    clientRequestId ? { ...bindings, clientRequestId } : bindings,
    opts,
  );
}

/**
 * Opções do FastifyAdapter para log e request id. O pino (logger do Fastify) sai no
 * mesmo formato do AppLogger: nível por nome, hora ISO, `message` e `requestId`. O
 * serializador de `req` (request-log.ts) já tira query string e cabeçalhos. O id é
 * sempre um UUID nosso (genReqId); o x-request-id recebido, se opaco e curto, entra
 * nas linhas da requisição como `clientRequestId`.
 */
export function fastifyObservabilityOptions() {
  return {
    requestIdHeader: false as const,
    genReqId,
    childLoggerFactory,
    logController: new LogController({ requestIdLogLabel: 'requestId' }),
    logger: {
      messageKey: 'message',
      timestamp: () => `,"time":"${new Date().toISOString()}"`,
      formatters: {
        level: (label: string) => ({ level: label }),
        bindings: () => ({}),
      },
      redact: ['req.headers.authorization', 'req.body.token'],
      serializers: {
        req: (req: LoggedRequest) => serializeRequestForLog(req),
      },
    },
  };
}
