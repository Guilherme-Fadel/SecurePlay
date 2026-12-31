import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerStorage } from '@nestjs/throttler';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type {
  PedidoDeLimite,
  RedisThrottlerStorage,
} from '../../redis/redis-throttler.storage';

export const PROXY_SECRET_HEADER = 'x-secureplay-proxy';
export const PROXY_CLIENT_IP_HEADER = 'x-secureplay-client-ip';

function sameSecret(received: unknown, expected: string): boolean {
  if (typeof received !== 'string' || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** IP do aluno repassado pelo proxy da Cloudflare Pages; só vale com o segredo compartilhado. */
export function proxiedClientIp(
  headers: Record<string, unknown> | undefined,
  secret = process.env.PROXY_SHARED_SECRET,
): string | null {
  if (!secret || !headers) return null;
  if (!sameSecret(headers[PROXY_SECRET_HEADER], secret)) return null;
  const ip = headers[PROXY_CLIENT_IP_HEADER];
  return typeof ip === 'string' && isIP(ip.trim()) ? ip.trim() : null;
}

/**
 * IP do cliente no cabeçalho preenchido pela borda (ex.: `cf-connecting-ip`), nomeado em
 * CLIENT_IP_HEADER. Só configure um cabeçalho que a borda sempre sobrescreve: um valor
 * enviado pelo próprio cliente não pode chegar intacto à API.
 */
export function edgeClientIp(
  headers: Record<string, unknown> | undefined,
  headerName = process.env.CLIENT_IP_HEADER,
): string | null {
  const name = headerName?.trim().toLowerCase();
  if (!name || !headers) return null;
  const raw = headers[name];
  const value = typeof raw === 'string' ? raw.trim() : '';
  return isIP(value) ? value : null;
}

/**
 * Fonte única do IP do cliente para os limites por IP, na ordem: proxy da Pages (com
 * segredo), cabeçalho da borda (CLIENT_IP_HEADER) e o IP calculado com TRUST_PROXY.
 */
export function clientIp(request: {
  headers?: Record<string, unknown>;
  ip?: string;
}): string {
  return (
    proxiedClientIp(request.headers) ??
    edgeClientIp(request.headers) ??
    request.ip ??
    ''
  );
}

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  /**
   * A biblioteca espera uma ida ao Redis por limite (três por requisição). Aqui ela roda
   * duas vezes sem rede: a primeira só anota quais limites valem para a rota; todos vão
   * ao Redis em um único EVAL; a segunda aplica as respostas (cabeçalhos e 429).
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const storage = this.storageService as Partial<RedisThrottlerStorage>;
    if (typeof storage.incrementarVarios !== 'function')
      return super.canActivate(context);

    const pedidos: PedidoDeLimite[] = [];
    await this.avaliarCom(
      context,
      {
        increment: (key, ttl, limit, blockDuration, throttlerName) => {
          pedidos.push({ key, ttl, limit, blockDuration, throttlerName });
          return Promise.resolve({
            totalHits: 0,
            timeToExpire: 0,
            isBlocked: false,
            timeToBlockExpire: 0,
          });
        },
      },
      false,
    );
    if (!pedidos.length) return true;

    const respostas = await storage.incrementarVarios(pedidos);
    let proxima = 0;
    return this.avaliarCom(
      context,
      { increment: () => Promise.resolve(respostas[proxima++]) },
      true,
    );
  }

  private avaliarCom(
    context: ExecutionContext,
    storageService: ThrottlerStorage,
    comCabecalhos: boolean,
  ): Promise<boolean> {
    const visao = Object.create(this, {
      storageService: { value: storageService },
      commonOptions: {
        value: comCabecalhos
          ? this.commonOptions
          : { ...this.commonOptions, setHeaders: false },
      },
    }) as ThrottlerGuard;
    return super.canActivate.call(visao, context) as Promise<boolean>;
  }

  protected getTracker(request: Record<string, any>): Promise<string> {
    // Com sessão, o limite é da conta: uma escola inteira sai pelo mesmo IP e uma turma
    // abrindo a mesma tela não pode dar 429. O JwtAuthGuard roda antes e já validou o usuário.
    const userId = (request.user as { userId?: unknown } | undefined)?.userId;
    if (typeof userId === 'number' || (typeof userId === 'string' && userId))
      return Promise.resolve(`usuario:${userId}`);
    // Atrás do proxy da Pages, request.ip é o IP da Cloudflare (igual para todos os alunos).
    // Fastify já aplica trustProxy ao calcular ip; ips[0] é o proxy mais próximo.
    return Promise.resolve(clientIp(request));
  }
}
