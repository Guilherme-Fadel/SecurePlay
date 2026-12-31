import type { ThrottlerStorage } from '@nestjs/throttler';
import {
  RedisThrottlerStorage,
  type PedidoDeLimite,
  type RespostaDeLimite,
} from '../../redis/redis-throttler.storage';

interface Janela {
  hits: number;
  expiraEm: number;
  bloqueadoAte: number;
}

const LIMPEZA_MS = 60_000;
/** Teto de janelas guardadas; cheio de verdade (ataque), as mais antigas saem primeiro. */
export const MAX_JANELAS = 50_000;

/**
 * Contadores de requisição na memória do processo, com a mesma regra do Redis. Os maiores
 * valem por um minuto, então perdê-los num deploy não muda nada, e cada requisição deixa
 * de esperar uma ida ao Redis. Só serve para UMA instância da API: com mais de uma, use
 * LIMITES_NO_REDIS=true. O bloqueio de conta por senha errada continua no Redis.
 */
export class MemoriaThrottlerStorage implements ThrottlerStorage {
  private readonly janelas = new Map<string, Janela>();
  private proximaLimpeza = 0;

  constructor(private readonly agora: () => number = Date.now) {}

  get tamanho(): number {
    return this.janelas.size;
  }

  // eslint-disable-next-line max-params -- assinatura da biblioteca
  increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<RespostaDeLimite> {
    return Promise.resolve(
      this.contar({ key, ttl, limit, blockDuration, throttlerName }),
    );
  }

  /** Na ordem, até o primeiro bloqueado: o recusado não conta nos limites seguintes. */
  incrementarVarios(pedidos: PedidoDeLimite[]): Promise<RespostaDeLimite[]> {
    const respostas: RespostaDeLimite[] = [];
    for (const pedido of pedidos) {
      const resposta = this.contar(pedido);
      respostas.push(resposta);
      if (resposta.isBlocked) break;
    }
    return Promise.resolve(respostas);
  }

  private contar(pedido: PedidoDeLimite): RespostaDeLimite {
    const agora = this.agora();
    this.limpar(agora);
    const chave = `${pedido.throttlerName}:${pedido.key}`;
    let janela = this.janelas.get(chave);
    if (janela && janela.bloqueadoAte > agora)
      return this.resposta(janela, agora);
    if (!janela || janela.expiraEm <= agora) {
      janela = { hits: 0, expiraEm: agora + pedido.ttl, bloqueadoAte: 0 };
      this.janelas.delete(chave);
      this.janelas.set(chave, janela);
    }
    janela.hits += 1;
    if (janela.hits > pedido.limit)
      janela.bloqueadoAte = agora + (pedido.blockDuration || pedido.ttl);
    return this.resposta(janela, agora);
  }

  private resposta(janela: Janela, agora: number): RespostaDeLimite {
    const segundos = (ate: number) =>
      Math.max(0, Math.ceil((ate - agora) / 1000));
    return {
      totalHits: janela.hits,
      timeToExpire: segundos(janela.expiraEm),
      isBlocked: janela.bloqueadoAte > agora,
      timeToBlockExpire: segundos(janela.bloqueadoAte),
    };
  }

  private limpar(agora: number): void {
    if (agora >= this.proximaLimpeza) {
      this.proximaLimpeza = agora + LIMPEZA_MS;
      for (const [chave, janela] of this.janelas)
        if (janela.expiraEm <= agora && janela.bloqueadoAte <= agora)
          this.janelas.delete(chave);
    }
    while (this.janelas.size >= MAX_JANELAS)
      this.janelas.delete(this.janelas.keys().next().value as string);
  }
}

/** Memória por padrão; Redis quando houver mais de uma instância da API. */
export function limitesDeRequisicao(
  redis: RedisThrottlerStorage,
  env: NodeJS.ProcessEnv = process.env,
): ThrottlerStorage {
  return env.LIMITES_NO_REDIS?.trim().toLowerCase() === 'true'
    ? redis
    : new MemoriaThrottlerStorage();
}
