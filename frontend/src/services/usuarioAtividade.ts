import { api } from './api';

export interface AcessoUsuario { ultimoLogin: string | null; ultimoUso: string | null; ultimaAtividade: string | null }

export interface AtividadeUsuario extends AcessoUsuario {
  emailConfirmadoEm: string | null;
  mfaAtivo: boolean;
  xpTotal: number;
  sequenciaAtual: number;
  aulasConcluidas: number;
  modulosConcluidos: number;
  missoesConcluidas: number;
  partidas: number;
  atividadesUltimos30Dias: number;
  recentes: Array<{ tipo: string; titulo: string | null; quando: string | null; xp: number }>;
}

const base = (empresaId?: number) => (empresaId ? `/platform/admin/empresas/${empresaId}` : '/admin/empresa');

/** Último login, último uso e última atividade dos usuários listados: da instituição, ou de todas quando `plataforma` sem `empresaId`. */
export async function obterAcessosUsuarios(ids: number[], empresaId?: number, plataforma = false): Promise<Record<string, AcessoUsuario>> {
  if (!ids.length) return {};
  const caminho = plataforma && !empresaId ? '/platform/admin' : base(empresaId);
  const response = await api.get<Record<string, AcessoUsuario>>(`${caminho}/acessos-usuarios?ids=${ids.join(',')}`);
  return response.data;
}

export async function obterAtividadeUsuario(usuarioId: number, empresaId?: number): Promise<AtividadeUsuario> {
  const response = await api.get<AtividadeUsuario>(`${base(empresaId)}/usuarios/${usuarioId}/atividade`);
  return response.data;
}

/** Mesma ficha, para o professor, pela turma do aluno. */
export async function obterAtividadeAlunoDaTurma(turmaId: number, alunoId: number): Promise<AtividadeUsuario> {
  const response = await api.get<AtividadeUsuario>(`/turmas/${turmaId}/alunos/${alunoId}/atividade`);
  return response.data;
}
