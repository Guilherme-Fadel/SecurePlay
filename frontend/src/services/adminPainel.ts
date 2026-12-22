import { api } from './api';

export type PainelPeriodo = 7 | 30;
export interface Comparacao { atual: number; anterior: number }

export interface PainelAdministrativo {
  dias: PainelPeriodo;
  inicio: string;
  alunosComAcesso: number;
  kpis: Record<'alunosAtivos' | 'aulas' | 'missoes' | 'partidas' | 'modulos' | 'xp', Comparacao>;
  serie: Array<{ dia: string; aulas: number; missoes: number; partidas: number; alunos: number }>;
  engajamento: { semana: number; mes: number; parados: number; nunca: number };
  modulos: Array<{ id: number; titulo: string; trilha: string; aulas: number; iniciaram: number; concluiram: number }>;
  turmas: Array<{ id: number; nome: string; anoLetivo: number; alunos: number; ativos: number; aulas: number }> | null;
  alunosSemTurma: number | null;
  turmasSemProfessor: number | null;
  atencao: Array<{ id: number; nome: string; turma: string | null; ultimaAtividade: string | null }> | null;
  destaques: Array<{ id: number; nome: string; xp: number }>;
  jogos: Array<{ slug: string; titulo: string; partidas: number; alunos: number }>;
  instituicoes: Array<{ id: number; nome: string; alunos: number; ativos: number }> | null;
  convitesVencendo: number;
  atualizadoEm: string;
}

/** Painel da Visão geral: instituição do administrador, uma instituição escolhida pela plataforma ou a plataforma inteira. */
export async function obterPainelAdministrativo(dias: PainelPeriodo, empresaId?: number, platform = false): Promise<PainelAdministrativo> {
  const base = platform ? '/platform/admin' : empresaId ? `/platform/admin/empresas/${empresaId}` : '/admin/empresa';
  const response = await api.get<PainelAdministrativo>(`${base}/painel?dias=${dias}`);
  return response.data;
}
