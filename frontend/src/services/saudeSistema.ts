import { api } from './api';

/** Painel de saúde do sistema (só platform_admin). Espelha `backend/src/saude/painel-saude.service.ts`. */
export type JanelaSaude = '1h' | '24h';

export interface TotaisSaude {
  requisicoes: number;
  erros4xx: number;
  erros5xx: number;
  mediaMs: number | null;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  /** Resposta mais lenta medida. */
  maxMs: number | null;
  /** Pedidos a endereços inexistentes (robôs), fora de todos os outros números. */
  robos: number;
}

export type TipoEmailSaude =
  | 'verificacao' | 'definir_senha' | 'recuperar_senha' | 'recuperar_mfa' | 'orientacao_acesso'
  | 'responsavel_confirmacao' | 'responsavel_resumo' | 'relatorio_professor' | 'relatorio_escola' | 'outro';

export interface FilaSaude { periodo: string | null; pendentes: number }

export interface JobSaude { nome: string; ultimaExecucao: string | null; duracaoMs: number | null; ok: boolean | null; erro: string | null }

export type BlocoSaude = 'requisicoes' | 'erros' | 'emails' | 'filas' | 'jobs';

export interface PainelSaude {
  geradoEm: string;
  servico: {
    status: 'ok' | 'indisponivel';
    checks: { database: 'ok' | 'falha'; redis: 'ok' | 'falha' };
    commit: string | null;
    iniciadoEm: string;
    uptimeSegundos: number;
    memoria: { rssMb: number; heapUsadoMb: number; heapTotalMb: number };
    /** Opcionais: a API pode ainda estar na versão anterior durante o deploy. */
    latencia?: { database: number | null; redis: number | null };
    cpuSeguradaPct?: number | null;
  };
  requisicoes: { total: TotaisSaude; rotas: Array<{ rota: string } & TotaisSaude> } | null;
  erros: { sentry: boolean; itens: Array<{ rota: string; status: number; erro: string; requestId?: string; em: string; sentryUrl: string | null }> } | null;
  emails: {
    porTipo: Array<{ tipo: TipoEmailSaude; enviados: number; falhas: number; semCota: number }>;
    porCategoria: { transacional: number; resumo: number };
    falhasRecentes: Array<{ tipo: TipoEmailSaude; em: string }>;
    orcamento: { usados: number; limite: number; reservaTransacional: number; tetoResumos: number };
    responsaveis: { usados: number; limite: number };
  } | null;
  filas: { confirmacoesResponsaveis: number; resumosResponsaveis: FilaSaude; relatoriosProfessores: FilaSaude; relatoriosEscolas: FilaSaude } | null;
  jobs: { habilitado: boolean; intervaloMinutos: number; ultimaRodada: string | null; jobs: JobSaude[] } | null;
  indisponiveis: BlocoSaude[];
}

export interface SerieSaude { janela: JanelaSaude; pontos: Array<{ inicio: string } & TotaisSaude>; indisponivel: boolean }

export async function obterSaudeSistema(): Promise<PainelSaude> {
  const response = await api.get<PainelSaude>('/platform/admin/saude');
  return response.data;
}

export async function obterSerieSaude(janela: JanelaSaude): Promise<SerieSaude> {
  const response = await api.get<SerieSaude>(`/platform/admin/saude/serie?janela=${janela}`);
  return response.data;
}
