import { Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { RedisService } from './redis.service';

export interface PedidoDeLimite {
  key: string;
  ttl: number;
  limit: number;
  blockDuration: number;
  throttlerName: string;
}

export type RespostaDeLimite = Awaited<
  ReturnType<ThrottlerStorage['increment']>
>;

/**
 * Avalia os limites na ordem e para no primeiro bloqueado, como a biblioteca faz: um
 * pedido recusado pelo limite curto não conta nos seguintes.
 */
const SCRIPT_LIMITES = `
  local respostas = {}
  for i = 1, #KEYS / 2 do
    local hitsKey = KEYS[i * 2 - 1]
    local blockKey = KEYS[i * 2]
    local ttl = tonumber(ARGV[i * 3 - 2])
    local limit = tonumber(ARGV[i * 3 - 1])
    local blockDuration = tonumber(ARGV[i * 3])
    local effectiveBlockDuration = blockDuration > 0 and blockDuration or ttl

    if redis.call('EXISTS', blockKey) == 1 then
      respostas[i] = { tonumber(redis.call('GET', hitsKey) or '0'), redis.call('PTTL', hitsKey), 1, redis.call('PTTL', blockKey) }
      return respostas
    end

    local hits = redis.call('INCR', hitsKey)
    if hits == 1 then redis.call('PEXPIRE', hitsKey, ttl) end
    local timeToExpire = redis.call('PTTL', hitsKey)

    if hits > limit then
      redis.call('SET', blockKey, '1', 'PX', effectiveBlockDuration)
      respostas[i] = { hits, timeToExpire, 1, effectiveBlockDuration }
      return respostas
    end

    respostas[i] = { hits, timeToExpire, 0, 0 }
  end
  return respostas
`;

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redisService: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<RespostaDeLimite> {
    const [resposta] = await this.incrementarVarios([
      { key, ttl, limit, blockDuration, throttlerName },
    ]);
    return resposta;
  }

  /** Todos os limites da requisição em uma ida ao Redis; termina no primeiro bloqueado. */
  async incrementarVarios(
    pedidos: PedidoDeLimite[],
  ): Promise<RespostaDeLimite[]> {
    const chaves = pedidos.flatMap(({ key, throttlerName }) => {
      const prefixo = `throttle:${throttlerName}:${key}`;
      return [prefixo, `${prefixo}:blocked`];
    });
    const respostas = (await this.redisService.eval(
      SCRIPT_LIMITES,
      chaves,
      pedidos.flatMap(({ ttl, limit, blockDuration }) => [
        ttl,
        limit,
        blockDuration,
      ]),
    )) as number[][];
    return respostas.map((r) => ({
      totalHits: Number(r[0]),
      timeToExpire: Math.max(0, Math.ceil(Number(r[1]) / 1000)),
      isBlocked: Number(r[2]) === 1,
      timeToBlockExpire: Math.max(0, Math.ceil(Number(r[3]) / 1000)),
    }));
  }
}
