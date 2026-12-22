import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service';

export const HEALTH_TIMEOUT_MS = 2000;
/** Por quanto tempo o último resultado responde sem tocar em banco e Redis. */
export const HEALTH_CACHE_MS = 2000;

export type EstadoDependencia = 'ok' | 'falha';

export interface ResultadoSaude {
  status: 'ok' | 'indisponivel';
  checks: { database: EstadoDependencia; redis: EstadoDependencia };
}

/** Resolve false se a verificação falhar ou passar do prazo; nunca rejeita. */
export async function comTimeout(
  verificacao: () => Promise<boolean>,
  ms: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const prazo = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([verificacao().catch(() => false), prazo]);
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);
  private ultimo: { resultado: ResultadoSaude; validoAte: number } | null =
    null;
  private emVoo: Promise<ResultadoSaude> | null = null;

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly redis: RedisService,
    @Inject('HEALTH_TIMEOUT_MS')
    private readonly timeoutMs: number = HEALTH_TIMEOUT_MS,
    @Optional()
    @Inject('HEALTH_CACHE_MS')
    private readonly cacheMs: number = HEALTH_CACHE_MS,
  ) {}

  /**
   * Resultado guardado em memória por `HEALTH_CACHE_MS` e um único check em voo por
   * vez: rajadas de /health (Render, monitores, curiosos) não martelam banco e Redis.
   */
  verificar(): Promise<ResultadoSaude> {
    if (this.ultimo && Date.now() < this.ultimo.validoAte)
      return Promise.resolve(this.ultimo.resultado);
    this.emVoo ??= this.checar()
      .then((resultado) => {
        this.ultimo = { resultado, validoAte: Date.now() + this.cacheMs };
        return resultado;
      })
      .finally(() => {
        this.emVoo = null;
      });
    return this.emVoo;
  }

  private async checar(): Promise<ResultadoSaude> {
    const [database, redis] = await Promise.all([
      comTimeout(async () => {
        await this.dataSource.query('SELECT 1');
        return true;
      }, this.timeoutMs),
      comTimeout(() => this.redis.ping(), this.timeoutMs),
    ]);
    const checks = {
      database: database ? 'ok' : 'falha',
      redis: redis ? 'ok' : 'falha',
    } as const;
    const ok = database && redis;
    if (!ok) {
      // Sem mensagem do driver: pode trazer host, usuário ou parâmetros.
      this.logger.warn(
        `Health check falhou: database=${checks.database} redis=${checks.redis}`,
      );
    }
    return { status: ok ? 'ok' : 'indisponivel', checks };
  }
}
