import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { FastifyInstance } from 'fastify';

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Só aceitamos um id vindo de fora (proxy da Pages, Render, cliente) se ele for curto e
 * opaco. Qualquer outra coisa é descartada e trocada por um UUID: o valor vai para logs,
 * respostas e Sentry, então não pode carregar texto livre nem quebrar a linha do log.
 */
const ID_ACEITO = /^[A-Za-z0-9._:-]{8,128}$/;

export function resolveRequestId(recebido: unknown): string {
  const valor: unknown = Array.isArray(recebido) ? recebido[0] : recebido;
  return typeof valor === 'string' && ID_ACEITO.test(valor)
    ? valor
    : randomUUID();
}

/** Fastify chama genReqId com o IncomingMessage cru, antes de criar o request. */
export function genReqId(req: Pick<IncomingMessage, 'headers'>): string {
  return resolveRequestId(req.headers?.[REQUEST_ID_HEADER]);
}

type RequestStore = { requestId: string };

const storage = new AsyncLocalStorage<RequestStore>();

/** Id da requisição em andamento, para o logger; undefined fora de uma requisição HTTP. */
export function currentRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}

export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return storage.run({ requestId }, fn);
}

/**
 * Devolve o id em toda resposta e abre o contexto assíncrono do handler. O contexto é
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
    runWithRequestId(request.id, done);
  });
}
