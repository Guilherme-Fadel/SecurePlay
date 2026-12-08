import { api } from './api';
import { baixarCsv } from './exportacao';
import type { LinhaBncc } from './bncc';

export type MesesDoRelatorio = 3 | 6 | 12;

/** Indicadores agregados (escola, mês ou turma); nenhum dado individual de aluno. */
export interface IndicadoresDoRelatorio {
  alunosCadastrados: number;
  alunosAtivos: number;
  engajamento: number;
  aulas: number;
  modulos: number;
  certificados: number;
  partidas: number;
  xp: number;
  xpMedio: number;
  acertoQuiz: number | null;
  quizzes: number;
  tarefas: { noPrazo: number; atrasadas: number; pendentes: number };
  desafios: { batidos: number; naoBatidos: number };
}

export interface RelatorioInstituicao {
  empresa: { id: number; nome: string };
  meses: MesesDoRelatorio;
  inicio: string;
  fim: string;
  resumo: IndicadoresDoRelatorio;
  porMes: Array<IndicadoresDoRelatorio & { mes: string }>;
  turmas: Array<IndicadoresDoRelatorio & { id: number; nome: string; anoLetivo: number }>;
  alunosSemTurma: number;
  geradoEm: string;
  /** Seção "BNCC" (R8): por habilidade marcada nas aulas da jornada; ausente em respostas antigas em cache. */
  bncc?: LinhaBncc[];
}

/** Escola do administrador (sem `empresaId`) ou a escola escolhida pela plataforma. */
function base(empresaId?: number) {
  return empresaId ? `/platform/admin/empresas/${empresaId}/relatorio-instituicao` : '/admin/empresa/relatorio-instituicao';
}

export async function obterRelatorioInstituicao(meses: MesesDoRelatorio, empresaId?: number): Promise<RelatorioInstituicao> {
  const response = await api.get<RelatorioInstituicao>(`${base(empresaId)}?meses=${meses}`);
  return response.data;
}

export function baixarPlanilhaInstituicao(meses: MesesDoRelatorio, empresaId?: number): Promise<void> {
  return baixarCsv(`${base(empresaId)}/csv`, { meses: String(meses) });
}
