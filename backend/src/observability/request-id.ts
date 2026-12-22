import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { FastifyInstance } from 'fastify';

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * O id da requisição é sempre nosso (UUID): um id escolhido pelo cliente poderia colidir
 * de propósito com o de outra requisição e confundir logs, respostas e Sentry. Um
 * x-request-id recebido (proxy da Pages, Render, cliente) só vai para o log, como campo
 * separado `clientRequestId`, e só se for curto e opaco: sem texto livre nem quebra de
 * linha.
 */
const ID_ACEITO = /^[A-Za-z0-9._:-]{8,128}$/;

/** x-request-id recebido, se for opaco; undefined caso contrário. */
export function clientRequestIdOf(recebido: unknown): string | undefined {
  const valor: unknown = Array.isArray(recebido) ? recebido[0] : recebido;
  return typeof valor === 'string' && ID_ACEITO.test(valor) ? valor : undefined;
}

/** Fastify chama genReqId com o IncomingMessage cru: o id é sempre gerado aqui. */
export function genReqId(): string {
  return randomUUID();
}

/** x-request-id válido do cliente a partir do IncomingMessage cru. */
export function clientRequestIdFromHeaders(
  req: Pick<IncomingMessage, 'headers'>,
): string | undefined {
  return clientRequestIdOf(req.headers?.[REQUEST_ID_HEADER]);
}

type RequestStore = { requestId: string; clientRequestId?: string };

const storage = new AsyncLocalStorage<RequestStore>();

/** Id da requisição em andamento, para o logger; undefined fora de uma requisição HTTP. */
export function currentRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}

/** x-request-id recebido do cliente na requisição em andamento, se válido. */
export function currentClientRequestId(): string | undefined {
  return storage.getStore()?.clientRequestId;
}

export function runWithRequestId<T>(
  requestId: string,
  fn: () => T,
  clientRequestId?: string,
): T {
  return storage.run(
    clientRequestId ? { requestId, clientRequestId } : { requestId },
    fn,
  );
}

/**
 * Devolve o nosso id em toda resposta e abre o contexto assíncrono do handler. O contexto é
 * aberto no preHandler (último hook antes do handler do Nest) porque o parse do corpo
 * pode perder o contexto aberto em hooks anteriores.
 */
export function registerRequestId(
  instance: Pick<FastifyInstance, 'addHook'>,
): void {
  instance.addHook('onRequest', (request, reply, done) => {
    reply.header(REQUEST_ID_HEADER, request.id);
    done();
  });
  instance.addHook('preHandler', (request, _reply, done) => {
    runWithRequestId(request.id, done, clientRequestIdFromHeaders(request.raw));
  });
}
