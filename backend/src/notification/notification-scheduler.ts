import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Repository } from 'typeorm';
import { RedisService } from '../redis/redis.service';
import { Notification } from './notification.entity';
import { executarSql } from './notification-sql';
import { NotificationJobs } from './notification-jobs';
import { erroParaLog } from '../common/utils/erro-log';

export interface NotificationJob {
  nome: string;
  executar(): Promise<void>;
}

/** Última execução de cada job, para o painel de saúde (só nome, horário, duração e erro). */
export interface EstadoDoJob {
  nome: string;
  ultimaExecucao: string | null;
  duracaoMs: number | null;
  ok: boolean | null;
  erro: string | null;
}

export interface EstadoDoAgendador {
  habilitado: boolean;
  intervaloMinutos: number;
  ultimaRodada: string | null;
  jobs: EstadoDoJob[];
}

export const CHAVE_ESTADO_JOBS = 'saude:jobs';
const CAMPO_RODADA = '__rodada';
const TTL_ESTADO_JOBS_SEGUNDOS = 14 * 24 * 60 * 60;
const SCRIPT_GRAVAR_ESTADO =
  "redis.call('HSET', KEYS[1], ARGV[1], ARGV[2]); redis.call('EXPIRE', KEYS[1], ARGV[3]); return 1";

const INTERVALO_MS = 60 * 60 * 1000;
const PRIMEIRA_EXECUCAO_MS = 60 * 1000;
const CHAVE_TRAVA = 'lock:notification-scheduler';
// Menor que o intervalo: a trava expira antes da próxima rodada.
const TTL_TRAVA_MS = 3300 * 1000;
const LOTE_RETENCAO = 1000;
const DIAS_LIDAS = 90;
const DIAS_NAO_LIDAS = 180;

/** Agendador horário das notificações; uma única instância executa por rodada (trava no Redis). */
@Injectable()
export class NotificationScheduler
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationScheduler.name);
  private timer?: NodeJS.Timeout;
  private primeira?: NodeJS.Timeout;
  readonly jobs: NotificationJob[];

  constructor(
    @Inject('NOTIFICATION_REPOSITORY')
    private readonly notificationRepository: Repository<Notification>,
    private readonly redis: RedisService,
    gestaoJobs: NotificationJobs,
  ) {
    this.jobs = [
      {
        nome: 'retencao',
        executar: async () => {
          await this.aplicarRetencao();
        },
      },
      ...gestaoJobs.jobs,
    ];
  }

  /** Jobs de outros módulos (ex.: tarefas da turma) entram na mesma rodada travada. */
  registrar(job: NotificationJob): void {
    if (this.jobs.some((existente) => existente.nome === job.nome)) return;
    this.jobs.push(job);
  }

  habilitado(): boolean {
    return (
      process.env.NODE_ENV !== 'test' &&
      process.env.NOTIFICATION_SCHEDULER_ENABLED !== 'false'
    );
  }

  onApplicationBootstrap(): void {
    if (!this.habilitado()) return;
    this.primeira = setTimeout(() => void this.rodar(), PRIMEIRA_EXECUCAO_MS);
    this.primeira.unref();
    this.timer = setInterval(() => void this.rodar(), INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.primeira) clearTimeout(this.primeira);
    if (this.timer) clearInterval(this.timer);
  }

  /** Executa os jobs se esta instância conseguir a trava; cada job é isolado. */
  async rodar(): Promise<boolean> {
    const dono = randomUUID();
    let travou = false;
    try {
      travou = await this.redis.acquireLease(CHAVE_TRAVA, dono, TTL_TRAVA_MS);
    } catch {
      this.logger.warn('Agendador de notificações: trava indisponível');
      return false;
    }
    if (!travou) return false;

    await this.gravarEstado(CAMPO_RODADA, { em: new Date().toISOString() });
    for (const job of this.jobs) {
      const inicio = Date.now();
      let erro: string | null = null;
      try {
        await job.executar();
      } catch (falha) {
        erro = erroParaLog(falha);
        this.logger.warn(`Job de notificações falhou: ${job.nome}`);
      }
      await this.gravarEstado(job.nome, {
        em: new Date(inicio).toISOString(),
        duracaoMs: Date.now() - inicio,
        ok: erro === null,
        erro,
      });
    }
    // A trava segue até expirar (TTL) para não repetir a rodada em outra instância.
    return true;
  }

  /** Estado de cada job registrado; job que nunca rodou aparece com campos nulos. */
  async estado(): Promise<EstadoDoAgendador> {
    const plano = (await this.redis.eval(
      "return redis.call('HGETALL', KEYS[1])",
      [CHAVE_ESTADO_JOBS],
      [],
    )) as unknown[] | null;
    const gravado = new Map<string, Record<string, unknown>>();
    for (let i = 0; i + 1 < (plano?.length ?? 0); i += 2) {
      try {
        gravado.set(
          String(plano![i]),
          JSON.parse(String(plano![i + 1])) as Record<string, unknown>,
        );
      } catch {
        // Valor corrompido: o job aparece como sem execução.
      }
    }
    const texto = (v: unknown) => (typeof v === 'string' ? v : null);
    return {
      habilitado: this.habilitado(),
      intervaloMinutos: INTERVALO_MS / 60_000,
      ultimaRodada: texto(gravado.get(CAMPO_RODADA)?.em),
      jobs: this.jobs.map(({ nome }) => {
        const e = gravado.get(nome);
        return {
          nome,
          ultimaExecucao: texto(e?.em),
          duracaoMs: typeof e?.duracaoMs === 'number' ? e.duracaoMs : null,
          ok: typeof e?.ok === 'boolean' ? e.ok : null,
          erro: texto(e?.erro),
        };
      }),
    };
  }

  /** Falha do Redis aqui nunca interrompe a rodada. */
  private async gravarEstado(campo: string, valor: object): Promise<void> {
    try {
      await this.redis.eval(
        SCRIPT_GRAVAR_ESTADO,
        [CHAVE_ESTADO_JOBS],
        [campo, JSON.stringify(valor), TTL_ESTADO_JOBS_SEGUNDOS],
      );
    } catch {
      // Estado do painel é acessório.
    }
  }

  /** Apaga lidas com mais de 90 dias e não lidas com mais de 180, em lotes. */
  async aplicarRetencao(agora: Date = new Date()): Promise<number> {
    const limite = (dias: number) =>
      new Date(agora.getTime() - dias * 24 * 60 * 60 * 1000);
    let removidas = 0;
    for (const [lida, dias] of [
      [1, DIAS_LIDAS],
      [0, DIAS_NAO_LIDAS],
    ] as const) {
      let afetadas = 0;
      do {
        const resultado = await executarSql(
          this.notificationRepository,
          'DELETE FROM notification WHERE readed = ? AND created_at < ? LIMIT ?',
          [lida, limite(dias), LOTE_RETENCAO],
        );
        afetadas = resultado.affectedRows ?? 0;
        removidas += afetadas;
      } while (afetadas >= LOTE_RETENCAO);
    }
    return removidas;
  }
}
