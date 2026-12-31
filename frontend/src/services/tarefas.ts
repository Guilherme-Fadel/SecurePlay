import { invalidateAdminResources } from '@/lib/adminCache';
import { api } from './api';
import type { Paginado } from './turmas';

export type TipoTarefa = 'aula' | 'jogo';
export type SituacaoDaTarefa = 'agendada' | 'em_andamento' | 'encerrada' | 'cancelada';
export type FiltroTarefas = 'em_andamento' | 'encerradas' | 'canceladas';
export type StatusNaTurma = 'no_prazo' | 'atrasada' | 'pendente';
export type StatusDoAluno = 'feita' | 'pendente' | 'atrasada';

export interface ContagemTarefa {
  no_prazo: number;
  atrasadas: number;
  pendentes: number;
  total_alunos: number;
}

export interface TarefaResumo {
  id: number;
  tipo: TipoTarefa;
  aula_id: number | null;
  modulo_id: number | null;
  game_key: string | null;
  titulo: string;
  titulo_personalizado: boolean;
  alvo_nome: string;
  instrucao: string | null;
  comeca_em: string;
  prazo: string;
  status: 'aberta' | 'cancelada';
  situacao: SituacaoDaTarefa;
  contagem: ContagemTarefa;
}

export interface AlunoNaTarefa {
  id: number;
  name: string;
  nickname: string | null;
  status: StatusNaTurma;
  feita_em: string | null;
}

export interface OpcoesDeTarefa {
  aulas: Array<{ aula_id: number; titulo: string; modulo_titulo: string; estado: 'fechada' | 'agendada' | 'aberta'; abre_em: string | null }>;
  jogos: Array<{ game_key: string; titulo: string }>;
}

export interface NovaTarefa {
  tipo: TipoTarefa;
  aula_id?: number;
  game_key?: string;
  titulo?: string;
  instrucao?: string;
  comeca_em?: string;
  prazo: string;
}

export interface TarefaDoAluno {
  id: number;
  tipo: TipoTarefa;
  titulo: string;
  instrucao: string | null;
  comeca_em: string;
  prazo: string;
  status: StatusDoAluno;
  feita_em: string | null;
  com_atraso: boolean;
  aula_id: number | null;
  modulo_id: number | null;
  game_key: string | null;
}

export interface MinhasTarefas {
  pendentes: TarefaDoAluno[];
  concluidas: TarefaDoAluno[];
}

/** Mesma rota para professor, admin da escola e plataforma: o escopo é decidido no servidor. */
const base = (turmaId: number) => `/turmas/${turmaId}/tarefas`;

function mudou(empresaId?: number) {
  invalidateAdminResources(empresaId, 'classes');
}

export async function listarTarefas(turmaId: number, filtros: { situacao?: FiltroTarefas; page?: number; pageSize?: number; ordenar?: string; direcao?: 'asc' | 'desc' }): Promise<Paginado<TarefaResumo>> {
  return (await api.get(base(turmaId), { params: filtros })).data;
}

export async function opcoesDeTarefa(turmaId: number): Promise<OpcoesDeTarefa> {
  return (await api.get(`${base(turmaId)}/opcoes`)).data;
}

export async function criarTarefa(turmaId: number, tarefa: NovaTarefa, empresaId?: number): Promise<TarefaResumo> {
  const result = await api.post(base(turmaId), tarefa);
  mudou(empresaId);
  return result.data;
}

export async function editarTarefa(turmaId: number, tarefaId: number, dados: { prazo?: string; instrucao?: string }, empresaId?: number): Promise<TarefaResumo> {
  const result = await api.put(`${base(turmaId)}/${tarefaId}`, dados);
  mudou(empresaId);
  return result.data;
}

export async function cancelarTarefa(turmaId: number, tarefaId: number, empresaId?: number): Promise<TarefaResumo> {
  const result = await api.post(`${base(turmaId)}/${tarefaId}/cancelar`);
  mudou(empresaId);
  return result.data;
}

export async function acompanhamentoTarefa(turmaId: number, tarefaId: number): Promise<{ tarefa: TarefaResumo; alunos: AlunoNaTarefa[] }> {
  return (await api.get(`${base(turmaId)}/${tarefaId}/acompanhamento`)).data;
}

/** Tarefas do aluno logado (a turma vem da sessão no servidor). */
export async function minhasTarefas(): Promise<MinhasTarefas> {
  return (await api.get('/minhas-tarefas')).data;
}
