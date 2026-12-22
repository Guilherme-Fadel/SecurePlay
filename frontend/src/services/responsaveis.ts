import { api } from './api';

export type StatusResponsavel = 'pendente' | 'confirmado' | 'descadastrado';

/** Responsável como a gestão vê na lista: e-mail sempre mascarado. */
export interface ResponsavelNaLista {
  id: number;
  email_mascarado: string;
  status: StatusResponsavel;
  na_fila: boolean;
  confirmacao_vencida: boolean;
  confirmacao_enviada_em: string | null;
  confirmado_em: string | null;
  descadastrado_em: string | null;
  ultimo_resumo_em: string | null;
  criado_em: string;
}

export interface ResponsaveisDoAluno {
  maximo: number;
  itens: ResponsavelNaLista[];
}

/** `na_fila`: a cota diária de e-mails acabou; a confirmação sai na próxima rodada. */
export interface ResultadoResponsavel {
  responsavel: ResponsavelNaLista;
  envio: 'enviada' | 'na_fila' | 'sem_mudanca';
}

const base = (turmaId: number, alunoId: number) => `/turmas/${turmaId}/alunos/${alunoId}/responsaveis`;

export async function listarResponsaveis(turmaId: number, alunoId: number): Promise<ResponsaveisDoAluno> {
  return (await api.get<ResponsaveisDoAluno>(base(turmaId, alunoId))).data;
}

/** E-mail completo só para editar. */
export async function obterResponsavel(turmaId: number, alunoId: number, id: number): Promise<ResponsavelNaLista & { email: string }> {
  return (await api.get<ResponsavelNaLista & { email: string }>(`${base(turmaId, alunoId)}/${id}`)).data;
}

export async function adicionarResponsavel(turmaId: number, alunoId: number, email: string): Promise<ResultadoResponsavel> {
  return (await api.post<ResultadoResponsavel>(base(turmaId, alunoId), { email })).data;
}

export async function editarResponsavel(turmaId: number, alunoId: number, id: number, email: string): Promise<ResultadoResponsavel> {
  return (await api.put<ResultadoResponsavel>(`${base(turmaId, alunoId)}/${id}`, { email })).data;
}

export async function removerResponsavel(turmaId: number, alunoId: number, id: number): Promise<void> {
  await api.delete(`${base(turmaId, alunoId)}/${id}`);
}

export async function reenviarConfirmacao(turmaId: number, alunoId: number, id: number): Promise<ResultadoResponsavel> {
  return (await api.post<ResultadoResponsavel>(`${base(turmaId, alunoId)}/${id}/reenviar`)).data;
}

/** Link novo (1 hora) para a gestão conferir o relatório que o responsável recebe. */
export async function gerarRelatorioDoAluno(turmaId: number, alunoId: number): Promise<{ caminho: string; expira_em: string }> {
  return (await api.post<{ caminho: string; expira_em: string }>(`${base(turmaId, alunoId)}/relatorio`)).data;
}

// ---- Páginas públicas do responsável (sem login; só o token) ----

export async function confirmarResponsavel(token: string): Promise<{ sucesso: boolean; primeiro_nome: string | null }> {
  return (await api.post<{ sucesso: boolean; primeiro_nome: string | null }>('/responsaveis/confirmar', { token })).data;
}

export async function descadastrarResponsavel(token: string): Promise<void> {
  await api.post('/responsaveis/descadastrar', { token });
}

export interface RelatorioDoAluno {
  aluno: { primeiro_nome: string; escola: string | null; turma: string | null };
  previa_da_gestao: boolean;
  gerado_em: string;
  expira_em: string;
  ultimos_7_dias: { aulas_concluidas: number; jogos_jogados: number; xp_ganho: number };
  modulos: Array<{ titulo: string; concluidas: number; total: number; percentual: number }>;
  ultimas_aulas: Array<{ titulo: string; modulo: string; concluida_em: string | null }>;
  jogos: { dias: number; jogos: Array<{ titulo: string; partidas: number }> };
  tarefas: Array<{ titulo: string; prazo: string; situacao: 'feita' | 'pendente' | 'atrasada'; feita_em: string | null }>;
  certificados: Array<{ modulo: string; concluido_em: string; codigo: string }>;
}

export async function obterRelatorio(token: string): Promise<RelatorioDoAluno> {
  return (await api.get<RelatorioDoAluno>(`/responsaveis/relatorio/${encodeURIComponent(token)}`)).data;
}
