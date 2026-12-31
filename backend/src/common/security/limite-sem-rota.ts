import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { clientIp } from './app-throttler.guard';

/**
 * Limite por IP para pedidos a endereços que não existem (404 "sem rota").
 *
 * O ThrottlerGuard do Nest só roda em rota casada: robôs que varrem a API atrás
 * de /.env, /wp-login.php, swagger etc. passavam sem limite nenhum. Quem usa a
 * plataforma não pede endereço inexistente, então o teto pode ser baixo: passou
 * dele, o IP leva 429 em qualquer endereço inexistente até a janela virar.
 * Rotas reais nunca são afetadas por este contador.
 *
 * Tudo em memória (uma instância no Render): mapa limitado em tamanho e limpo a
 * cada janela, para que um ataque com muitos IPs não cresça a memória sem fim.
 */
export const SEM_ROTA_LIMITE = 20;
export const SEM_ROTA_JANELA_MS = 60_000;
export const SEM_ROTA_MAX_IPS = 10_000;

export class LimiteSemRota {
  private contagem = new Map<string, number>();
  private inicio: number;

  constructor(
    private readonly limite = SEM_ROTA_LIMITE,
    private readonly janelaMs = SEM_ROTA_JANELA_MS,
    private readonly maxIps = SEM_ROTA_MAX_IPS,
    agora: number = Date.now(),
  ) {
    this.inicio = agora;
  }

  /** Soma um pedido sem rota do IP; devolve false quando ele passou do teto. */
  permitir(ip: string, agora: number = Date.now()): boolean {
    if (agora - this.inicio >= this.janelaMs) {
      this.contagem.clear();
      this.inicio = agora;
    }
    const atual = this.contagem.get(ip);
    if (atual === undefined && this.contagem.size >= this.maxIps) return false;
    const proximo = (atual ?? 0) + 1;
    this.contagem.set(ip, proximo);
    return proximo <= this.limite;
  }

  segundosAteVirar(agora: number = Date.now()): number {
    return Math.max(
      1,
      Math.ceil((this.janelaMs - (agora - this.inicio)) / 1000),
    );
  }
}

/** Liga o limite no Fastify: só age quando o pedido não casou com nenhuma rota. */
export function registrarLimiteSemRota(
  instance: Pick<FastifyInstance, 'addHook'>,
  limite = new LimiteSemRota(),
): void {
  instance.addHook(
    'onRequest',
    (request: FastifyRequest, reply: FastifyReply, done: () => void) => {
      if (request.routeOptions?.url || request.method === 'OPTIONS') {
        done();
        return;
      }
      if (limite.permitir(clientIp(request))) {
        done();
        return;
      }
      void reply
        .code(429)
        .header('retry-after', String(limite.segundosAteVirar()))
        .send({ statusCode: 429, message: 'Muitas requisições.' });
    },
  );
}
