import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service';

export const HEALTH_TIMEOUT_MS = 2000;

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

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly redis: RedisService,
    @Inject('HEALTH_TIMEOUT_MS')
    private readonly timeoutMs: number = HEALTH_TIMEOUT_MS,
  ) {}

  async verificar(): Promise<ResultadoSaude> {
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
