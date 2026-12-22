import { invalidateAdminResources } from '@/lib/adminCache';
import { api } from './api';
import type { Paginado } from './turmas';

export type StatusDesafio = 'em_andamento' | 'concluido' | 'nao_batido' | 'cancelado';
export type SituacaoDesafio = 'agendado' | StatusDesafio;

export interface DesafioResumo {
  id: number;
  game_key: string;
  jogo_nome: string;
  meta: number;
  /** Segunda-feira da semana (`YYYY-MM-DD`, calendário de Brasília). */
  semana_inicio: string;
  comeca_em: string;
  /** Fim exclusivo: segunda seguinte 00:00 de Brasília. */
  termina_em: string;
  status: StatusDesafio;
  situacao: SituacaoDesafio;
  concluido_em: string | null;
  progresso: {
    total: number;
    meta: number;
    percentual: number;
    alunos_ativos: number | null;
    alunos_que_jogaram: number | null;
  };
  pode_editar: boolean;
  pode_cancelar: boolean;
}

/** Só para a gestão: nome real e apelido (regra S10). */
export interface ContribuicaoNoDesafio {
  id: number;
  name: string;
  nickname: string | null;
  partidas: number;
  contam: number;
}

export interface SemanaDoDesafio {
  semana_inicio: string;
  rotulo: string;
  comeca_em: string;
  termina_em: string;
  atual: boolean;
  ocupada: boolean;
}

export interface OpcoesDeDesafio {
  jogos: Array<{ game_key: string; titulo: string }>;
  semanas: SemanaDoDesafio[];
  alunos_ativos: number;
  meta_sugerida: number;
  meta_min: number;
  meta_max: number;
  teto_por_aluno: number;
}

export interface NovoDesafio {
  game_key: string;
  meta: number;
  semana_inicio: string;
}

export interface DesafioDoAluno {
  id: number;
  game_key: string;
  jogo_nome: string;
  meta: number;
  total: number;
  percentual: number;
  minhas_partidas: number;
  teto_por_aluno: number;
  termina_em: string;
  status: 'em_andamento' | 'concluido';
  concluido_em: string | null;
}

export interface MedalhaDaTurma {
  id: number;
  jogo_nome: string;
  semana_inicio: string;
  rotulo_semana: string;
  meta: number;
  concluido_em: string | null;
}

export interface MeuDesafio {
  atual: DesafioDoAluno | null;
  medalhas: MedalhaDaTurma[];
}

/** Mesma rota para professor, admin da escola e plataforma: o escopo é decidido no servidor. */
const base = (turmaId: number) => `/turmas/${turmaId}/desafios`;

function mudou(empresaId?: number) {
  invalidateAdminResources(empresaId, 'classes');
}

export async function listarDesafios(turmaId: number, filtros: { page?: number; pageSize?: number }): Promise<Paginado<DesafioResumo>> {
  return (await api.get(base(turmaId), { params: filtros })).data;
}

export async function opcoesDeDesafio(turmaId: number): Promise<OpcoesDeDesafio> {
  return (await api.get(`${base(turmaId)}/opcoes`)).data;
}

export async function criarDesafio(turmaId: number, desafio: NovoDesafio, empresaId?: number): Promise<DesafioResumo> {
  const result = await api.post(base(turmaId), desafio);
  mudou(empresaId);
  return result.data;
}

export async function editarMetaDoDesafio(turmaId: number, desafioId: number, meta: number, empresaId?: number): Promise<DesafioResumo> {
  const result = await api.put(`${base(turmaId)}/${desafioId}`, { meta });
  mudou(empresaId);
  return result.data;
}

export async function cancelarDesafio(turmaId: number, desafioId: number, empresaId?: number): Promise<DesafioResumo> {
  const result = await api.post(`${base(turmaId)}/${desafioId}/cancelar`);
  mudou(empresaId);
  return result.data;
}

export async function detalheDoDesafio(turmaId: number, desafioId: number): Promise<{ desafio: DesafioResumo; contribuicoes: ContribuicaoNoDesafio[] }> {
  return (await api.get(`${base(turmaId)}/${desafioId}`)).data;
}

/** Desafio da turma do aluno logado (a turma vem da sessão no servidor). */
export async function meuDesafio(): Promise<MeuDesafio> {
  return (await api.get('/minhas-turmas/desafio')).data;
}
