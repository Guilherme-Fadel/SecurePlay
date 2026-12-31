import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service';
import { HealthService, type ResultadoSaude } from '../health/health.service';
import {
  NotificationScheduler,
  type EstadoDoAgendador,
} from '../notification/notification-scheduler';
import { getLocalDateKey } from '../common/utils/date.utils';
import {
  chaveDoOrcamento,
  limiteTotalDiario,
  reservaTransacional,
  tetoDaCategoria,
} from '../registration/email-orcamento';
import {
  lerEstatisticasEmail,
  type EstatisticasEmail,
} from '../registration/email-estatisticas';
import { ResponsavelAluno } from '../responsaveis/responsavel-aluno.entity';
import {
  chaveCotaResponsaveis,
  ondeConfirmacaoNaFila,
} from '../responsaveis/responsaveis-envio.service';
import { ondeResumoPendente } from '../responsaveis/responsaveis-resumo.service';
import {
  limiteDiarioEmails,
  semanaDoResumo,
} from '../responsaveis/responsaveis-regras';
import { contarPendentes } from '../relatorios-email/relatorios-email-dados';
import {
  mesDoRelatorio,
  semanaDoRelatorio,
} from '../relatorios-email/relatorios-email-regras';
import {
  LeituraMetricas,
  type ErroRecente,
  type JanelaSerie,
  type PontoSerie,
  type RotaResumo,
  type Totais,
} from './metricas-leitura';
import { lerCpuSegurada, menorIdaEVolta } from './medida-servidor';

/** Prazo de cada bloco do painel: Redis ou banco lento não seguram a resposta. */
export const PRAZO_BLOCO_MS = 3000;
/** Rotas mostradas no painel (as de mais requisições nas últimas 24 h). */
export const MAX_ROTAS_PAINEL = 25;

const MB = 1024 * 1024;

export interface ServicoSaude {
  status: ResultadoSaude['status'];
  checks: ResultadoSaude['checks'];
  commit: string | null;
  iniciadoEm: string;
  uptimeSegundos: number;
  memoria: { rssMb: number; heapUsadoMb: number; heapTotalMb: number };
  /** Ida e volta até cada dependência, em ms; null se não respondeu. */
  latencia: { database: number | null; redis: number | null };
  /** % do tempo ativo em que o plano segurou a CPU; null se não dá para medir. */
  cpuSeguradaPct: number | null;
}

export type ErroDoPainel = ErroRecente & { sentryUrl: string | null };

export interface EmailsDoPainel extends EstatisticasEmail {
  orcamento: {
    usados: number;
    limite: number;
    reservaTransacional: number;
    tetoResumos: number;
  };
  responsaveis: { usados: number; limite: number };
}

export interface FilaPendente {
  periodo: string | null;
  pendentes: number;
}

export interface FilasDoPainel {
  confirmacoesResponsaveis: number;
  resumosResponsaveis: FilaPendente;
  relatoriosProfessores: FilaPendente;
  relatoriosEscolas: FilaPendente;
}

export type BlocoDoPainel =
  | 'requisicoes'
  | 'erros'
  | 'emails'
  | 'filas'
  | 'jobs';

export interface PainelSaude {
  geradoEm: string;
  servico: ServicoSaude;
  requisicoes: { total: Totais; rotas: RotaResumo[] } | null;
  erros: { sentry: boolean; itens: ErroDoPainel[] } | null;
  emails: EmailsDoPainel | null;
  filas: FilasDoPainel | null;
  jobs: EstadoDoAgendador | null;
  /** Blocos que não responderam (Redis ou banco fora, ou prazo esgotado). */
  indisponiveis: BlocoDoPainel[];
}

export interface SerieDoPainel {
  janela: JanelaSerie;
  pontos: PontoSerie[];
  indisponivel: boolean;
}

/** Resolve `null` se falhar ou passar do prazo; nunca rejeita. */
export async function comPrazo<T>(
  bloco: () => Promise<T>,
  ms: number = PRAZO_BLOCO_MS,
): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const prazo = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([bloco().catch(() => null), prazo]);
  } finally {
    clearTimeout(timer);
  }
}

/** Só o hash do commit (hex), curto; qualquer outra coisa vira `null`. */
export function commitDoDeploy(
  bruto: string | undefined = process.env.RENDER_GIT_COMMIT,
): string | null {
  const valor = bruto?.trim().toLowerCase() ?? '';
  return /^[0-9a-f]{7,40}$/.test(valor) ? valor.slice(0, 12) : null;
}

/**
 * Base da busca de issues no Sentry: só com SENTRY_DSN e SENTRY_ORG_URL https
 * sem credenciais (ex.: `https://minha-org.sentry.io`). Fora disso, sem link.
 */
export function baseDoSentry(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (!env.SENTRY_DSN?.trim()) return null;
  const bruto = env.SENTRY_ORG_URL?.trim();
  if (!bruto) return null;
  try {
    const url = new URL(bruto);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}/issues/`;
  } catch {
    return null;
  }
}

/** Link para os eventos com a tag `request_id` (posta pelo filtro de exceções). */
export function linkDoSentry(
  base: string | null,
  requestId: string | undefined,
): string | null {
  if (!base || !requestId || !/^[A-Za-z0-9-]{1,64}$/.test(requestId))
    return null;
  return `${base}?query=${encodeURIComponent(`request_id:${requestId}`)}`;
}

const SCRIPT_MGET = "return redis.call('MGET', unpack(KEYS))";

/**
 * Painel de saúde da plataforma (só platform_admin): junta o /health, o processo,
 * as métricas de requisições, os últimos 5xx, os e-mails do dia, as filas e os
 * jobs do agendador. Cada bloco tem prazo próprio e falha sozinho (vira `null`
 * e entra em `indisponiveis`); nada aqui é guardado em cache.
 */
@Injectable()
export class PainelSaudeService {
  private readonly logger = new Logger(PainelSaudeService.name);
  private readonly leitura: LeituraMetricas;

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly redis: RedisService,
    private readonly health: HealthService,
    @Optional() private readonly agendador?: NotificationScheduler,
  ) {
    this.leitura = new LeituraMetricas(redis);
  }

  async painel(agora: Date = new Date()): Promise<PainelSaude> {
    const [servico, requisicoes, erros, emails, filas, jobs] =
      await Promise.all([
        this.servico(),
        comPrazo(() => this.requisicoes(agora)),
        comPrazo(() => this.erros()),
        comPrazo(() => this.emails(agora)),
        comPrazo(() => this.filas(agora)),
        this.agendador
          ? comPrazo(() => this.agendador!.estado())
          : Promise.resolve(null),
      ]);
    const blocos = { requisicoes, erros, emails, filas, jobs };
    const indisponiveis = (Object.keys(blocos) as BlocoDoPainel[]).filter(
      (bloco) => blocos[bloco] === null,
    );
    if (indisponiveis.length)
      this.logger.warn(
        `Painel de saúde sem os blocos: ${indisponiveis.join(', ')}.`,
      );
    return {
      geradoEm: agora.toISOString(),
      servico,
      ...blocos,
      indisponiveis,
    };
  }

  async serie(
    janela: JanelaSerie,
    agora: number = Date.now(),
  ): Promise<SerieDoPainel> {
    const pontos = await comPrazo(() => this.leitura.serie(janela, agora));
    return { janela, pontos: pontos ?? [], indisponivel: pontos === null };
  }

  private async servico(): Promise<ServicoSaude> {
    const [saude, database, redis, cpuSeguradaPct] = await Promise.all([
      this.health.verificar(),
      comPrazo(() => menorIdaEVolta(() => this.dataSource.query('SELECT 1'))),
      comPrazo(() => menorIdaEVolta(() => this.redis.ping())),
      lerCpuSegurada(),
    ]);
    const memoria = process.memoryUsage();
    const uptime = process.uptime();
    return {
      status: saude.status,
      checks: saude.checks,
      commit: commitDoDeploy(),
      iniciadoEm: new Date(Date.now() - uptime * 1000).toISOString(),
      uptimeSegundos: Math.floor(uptime),
      memoria: {
        rssMb: Math.round(memoria.rss / MB),
        heapUsadoMb: Math.round(memoria.heapUsed / MB),
        heapTotalMb: Math.round(memoria.heapTotal / MB),
      },
      latencia: { database, redis },
      cpuSeguradaPct,
    };
  }

  private async requisicoes(agora: Date) {
    const { total, rotas } = await this.leitura.porRota(agora.getTime());
    return {
      total,
      rotas: rotas
        .sort(
          (a, b) =>
            b.requisicoes - a.requisicoes || a.rota.localeCompare(b.rota),
        )
        .slice(0, MAX_ROTAS_PAINEL),
    };
  }

  private async erros() {
    const base = baseDoSentry();
    const itens = await this.leitura.errosRecentes();
    return {
      sentry: base !== null,
      itens: itens.map((erro) => ({
        ...erro,
        sentryUrl: linkDoSentry(base, erro.requestId),
      })),
    };
  }

  private async emails(agora: Date): Promise<EmailsDoPainel> {
    const dia = getLocalDateKey(agora);
    const [estatisticas, contadores] = await Promise.all([
      lerEstatisticasEmail(this.redis, agora),
      this.redis.eval(
        SCRIPT_MGET,
        [chaveDoOrcamento(dia), chaveCotaResponsaveis(dia)],
        [],
      ) as Promise<unknown[] | null>,
    ]);
    const numero = (valor: unknown) => Number(valor ?? 0) || 0;
    const limite = limiteTotalDiario();
    const reserva = reservaTransacional();
    return {
      ...estatisticas,
      orcamento: {
        usados: numero(contadores?.[0]),
        limite,
        reservaTransacional: reserva,
        tetoResumos: tetoDaCategoria('resumo', limite, reserva),
      },
      responsaveis: {
        // A cota dos responsáveis conta reservas, inclusive as que passaram do limite.
        usados: Math.min(numero(contadores?.[1]), limiteDiarioEmails()),
        limite: limiteDiarioEmails(),
      },
    };
  }

  private async filas(agora: Date): Promise<FilasDoPainel> {
    const repo = this.dataSource.getRepository(ResponsavelAluno);
    const semanaResp = semanaDoResumo(agora);
    const semanaProf = semanaDoRelatorio(agora);
    const mes = mesDoRelatorio(agora);
    const [confirmacoes, resumos, professores, escolas] = await Promise.all([
      repo.count({ where: ondeConfirmacaoNaFila() }),
      semanaResp
        ? repo.count({ where: ondeResumoPendente(semanaResp) })
        : Promise.resolve(0),
      semanaProf
        ? contarPendentes(
            this.dataSource,
            'semanal_professor',
            semanaProf,
            agora,
          )
        : Promise.resolve(0),
      mes
        ? contarPendentes(this.dataSource, 'mensal_escola', mes, agora)
        : Promise.resolve(0),
    ]);
    return {
      confirmacoesResponsaveis: confirmacoes,
      resumosResponsaveis: { periodo: semanaResp, pendentes: resumos },
      relatoriosProfessores: { periodo: semanaProf, pendentes: professores },
      relatoriosEscolas: { periodo: mes, pendentes: escolas },
    };
  }
}
