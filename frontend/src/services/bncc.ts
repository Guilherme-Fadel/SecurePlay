import { api } from './api';
import type { Pagina } from './jogosAdmin';

/** Catálogo da BNCC (R8): o console da plataforma cadastra; o editor de aula e o plano de aula marcam. */

const BASE = '/platform/admin/conteudo/bncc';

export interface HabilidadeBncc {
  id: number;
  codigo: string;
  descricao: string;
  eixo: string;
  ano_inicial: number | null;
  ano_final: number | null;
  ativo: boolean;
}

export type DadosHabilidade = Partial<Omit<HabilidadeBncc, 'id'>>;

/** Até 10 habilidades por aula ou por plano de aula (o backend confere de novo). */
export const BNCC_POR_AULA = 10;

export const listarHabilidades = async (busca: string, page: number, situacao: 'ativas' | 'todas' = 'ativas'): Promise<Pagina<HabilidadeBncc>> =>
  (await api.get(BASE, { params: { ...(busca.trim() ? { busca: busca.trim() } : {}), page, situacao } })).data;

/** Catálogo (só ativas) para quem adapta o plano de aula da turma: professor, coordenação, direção. */
export const listarHabilidadesDaTurma = async (turmaId: number, busca: string, page: number): Promise<Pagina<HabilidadeBncc>> =>
  (await api.get(`/turmas/${turmaId}/bncc/catalogo`, { params: { ...(busca.trim() ? { busca: busca.trim() } : {}), page } })).data;

export const criarHabilidade = async (dados: DadosHabilidade): Promise<HabilidadeBncc> => (await api.post(BASE, dados)).data;

export const atualizarHabilidade = async (id: number, dados: DadosHabilidade): Promise<HabilidadeBncc> => (await api.patch(`${BASE}/${id}`, dados)).data;

/** Uma linha da seção "BNCC" dos relatórios: só números agregados, nenhum aluno. */
export interface LinhaBncc {
  habilidadeId: number;
  codigo: string;
  descricao: string;
  eixo: string;
  aulas: number;
  /** % de alunos que concluíram as aulas marcadas; null sem alunos. */
  conclusao: number | null;
  /** Acerto médio nos quizzes dessas aulas; null sem quiz feito. */
  acertoQuiz: number | null;
  quizzes: number;
}

export const obterBnccTurma = async (turmaId: number): Promise<{ turma: { id: number; nome: string }; habilidades: LinhaBncc[] }> =>
  (await api.get(`/turmas/${turmaId}/bncc`)).data;

/** `3º ao 5º ano`, `2º ano` ou vazio. */
export function anosDaHabilidade(h: Pick<HabilidadeBncc, 'ano_inicial' | 'ano_final'>): string {
  const { ano_inicial: de, ano_final: ate } = h;
  if (de && ate) return de === ate ? `${de}º ano` : `${de}º ao ${ate}º ano`;
  if (de) return `a partir do ${de}º ano`;
  if (ate) return `até o ${ate}º ano`;
  return '';
}
