import { invalidateAdminResources } from '@/lib/adminCache';
import { api } from './api';
import { baixarArquivo, baixarCsv } from './exportacao';
import type { FaixaEtaria, NivelJogo } from '@/lib/nivelJogo';

export interface TurmaResumo {
  id: number;
  empresa_id: number;
  nome: string;
  ano_letivo: number;
  ativa: boolean;
  professores: number;
  alunos: number;
  proxima_abertura: string | null;
}

export interface Paginado<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AlunoDaTurma {
  id: number;
  name: string;
  nickname: string | null;
  entrou_em: string;
}

export interface ProfessorDaTurma {
  id: number;
  name: string;
  email: string;
}

export type EstadoEdicao = 'fechada' | 'agendada' | 'aberta';

export interface JornadaEdicao {
  turma: { id: number; nome: string; ano_letivo: number; ativa: boolean } & JogosDaTurma;
  resumo: {
    aulasAbertas: number;
    proximaAbertura: { aula_id: number; titulo: string; abre_em: string } | null;
  };
  modulos: Array<{
    modulo_id: number;
    titulo: string;
    posicao: number;
    aulas: Array<{ aula_id: number; titulo: string; ordem: number; estado: EstadoEdicao; abre_em: string | null }>;
  }>;
  catalogo: Array<{ modulo_id: number; titulo: string }>;
}

export type DefinirAbertura = { modo: 'agora' } | { modo: 'agendar'; abre_em: string };

export interface FiltrosTurmas {
  page?: number;
  pageSize?: number;
  busca?: string;
  ano_letivo?: number;
  situacao?: 'ativa' | 'arquivada';
  /** Coluna do cabeçalho da grid e direção. */
  ordenar?: string;
  direcao?: 'asc' | 'desc';
}

/** Faixa etária e travas de nível dos jogos da turma (J8). */
export interface JogosDaTurma {
  faixa_etaria: FaixaEtaria;
  /** Nível travado para todos os jogos; `null` = automático. */
  nivel_jogos: NivelJogo | null;
  /** Nível travado por jogo; jogo ausente segue `nivel_jogos`. */
  niveis_jogos: Partial<Record<string, NivelJogo>>;
}

/** Faixa etária só no formulário da gestão; ausente = mantém. */
export type DadosTurma = { nome: string; ano_letivo: number; faixa_etaria?: FaixaEtaria };

/** Gestão da escola do admin ou, com `empresaId`, da escola escolhida pela plataforma. */
export function turmaAdminPath(empresaId?: number): string {
  return empresaId === undefined ? '/admin/empresa/turmas' : `/platform/admin/empresas/${empresaId}/turmas`;
}

function mudou(empresaId?: number) {
  invalidateAdminResources(empresaId, 'classes', 'invitations', 'users', 'audit-events');
}

export async function listarTurmas(filtros: FiltrosTurmas, empresaId?: number): Promise<Paginado<TurmaResumo>> {
  return (await api.get(turmaAdminPath(empresaId), { params: filtros })).data;
}

/** Plataforma: turmas de todas as escolas, ou só da escolhida em `empresa_id`, com o nome da escola. */
export type TurmaDaPlataforma = TurmaResumo & { empresa_nome: string };
export async function listarTurmasPlataforma(filtros: FiltrosTurmas & { empresa_id?: number }): Promise<Paginado<TurmaDaPlataforma>> {
  return (await api.get('/platform/admin/turmas', { params: filtros })).data;
}

export async function criarTurma(data: DadosTurma, empresaId?: number): Promise<TurmaResumo> {
  const result = await api.post(turmaAdminPath(empresaId), data);
  mudou(empresaId);
  return result.data;
}

export async function atualizarTurma(turmaId: number, data: DadosTurma, empresaId?: number): Promise<TurmaResumo> {
  const result = await api.put(`${turmaAdminPath(empresaId)}/${turmaId}`, data);
  mudou(empresaId);
  return result.data;
}

export async function arquivarTurma(turmaId: number, empresaId?: number): Promise<TurmaResumo> {
  const result = await api.post(`${turmaAdminPath(empresaId)}/${turmaId}/arquivar`);
  mudou(empresaId);
  return result.data;
}

export async function reativarTurma(turmaId: number, empresaId?: number): Promise<TurmaResumo> {
  const result = await api.post(`${turmaAdminPath(empresaId)}/${turmaId}/reativar`);
  mudou(empresaId);
  return result.data;
}

export async function listarProfessoresTurma(turmaId: number, empresaId?: number): Promise<ProfessorDaTurma[]> {
  return (await api.get(`${turmaAdminPath(empresaId)}/${turmaId}/professores`)).data;
}

export async function vincularProfessorTurma(turmaId: number, usuarioId: number, empresaId?: number): Promise<void> {
  await api.post(`${turmaAdminPath(empresaId)}/${turmaId}/professores`, { usuario_id: usuarioId });
  mudou(empresaId);
}

export async function desvincularProfessorTurma(turmaId: number, usuarioId: number, empresaId?: number): Promise<void> {
  await api.delete(`${turmaAdminPath(empresaId)}/${turmaId}/professores/${usuarioId}`);
  mudou(empresaId);
}

export async function listarAlunosTurma(turmaId: number, filtros: { page?: number; pageSize?: number; busca?: string; ordenar?: string; direcao?: 'asc' | 'desc' }, empresaId?: number): Promise<Paginado<AlunoDaTurma>> {
  return (await api.get(`${turmaAdminPath(empresaId)}/${turmaId}/alunos`, { params: filtros })).data;
}

export async function adicionarAlunosTurma(turmaId: number, usuarioIds: number[], empresaId?: number): Promise<{ adicionados: number; movidos: number }> {
  const result = await api.post(`${turmaAdminPath(empresaId)}/${turmaId}/alunos`, { usuario_ids: usuarioIds });
  mudou(empresaId);
  return result.data;
}

export async function removerAlunoTurma(turmaId: number, usuarioId: number, empresaId?: number): Promise<void> {
  await api.delete(`${turmaAdminPath(empresaId)}/${turmaId}/alunos/${usuarioId}`);
  mudou(empresaId);
}

/** Aviso manual da gestão para os alunos ativos da turma; o link do sino é fixado pelo servidor. */
export async function enviarAvisoTurma(turmaId: number, aviso: { title: string; message: string }, empresaId?: number): Promise<{ enviados: number }> {
  return (await api.post(`${turmaAdminPath(empresaId)}/${turmaId}/avisos`, aviso)).data;
}

export async function minhasTurmas(): Promise<TurmaResumo[]> {
  return (await api.get('/turmas/minhas')).data;
}

export async function obterJornada(turmaId: number): Promise<JornadaEdicao> {
  return (await api.get(`/turmas/${turmaId}/jornada`)).data;
}

/** Mudanças na jornada alteram a "próxima abertura" da lista de turmas e a auditoria do escopo. */
function jornadaMudou(empresaId?: number) {
  invalidateAdminResources(empresaId, 'classes', 'audit-events');
}

export async function salvarModulosJornada(turmaId: number, moduloIds: number[], empresaId?: number): Promise<JornadaEdicao> {
  const result = await api.put(`/turmas/${turmaId}/jornada/modulos`, { modulo_ids: moduloIds });
  jornadaMudou(empresaId);
  return result.data;
}

export async function definirAberturaAula(turmaId: number, aulaId: number, data: DefinirAbertura, empresaId?: number): Promise<JornadaEdicao & { abertasEmCascata: number[] }> {
  const result = await api.put(`/turmas/${turmaId}/jornada/aulas/${aulaId}/abertura`, data);
  jornadaMudou(empresaId);
  return result.data;
}

export async function cancelarAberturaAula(turmaId: number, aulaId: number, empresaId?: number): Promise<JornadaEdicao> {
  const result = await api.delete(`/turmas/${turmaId}/jornada/aulas/${aulaId}/abertura`);
  jornadaMudou(empresaId);
  return result.data;
}

/** Trava de nível dos jogos: professor vinculado e gestão no escopo. `null` destrava. */
export async function definirNiveisJogos(
  turmaId: number,
  travas: { nivel_jogos?: NivelJogo | null; niveis_jogos?: Record<string, NivelJogo | null> },
  empresaId?: number,
): Promise<JogosDaTurma> {
  const result = await api.put(`/turmas/${turmaId}/jogos/nivel`, travas);
  jornadaMudou(empresaId);
  return result.data;
}

export async function listarAlunosDaJornada(turmaId: number, filtros: { page?: number; pageSize?: number; busca?: string; ordenar?: string; direcao?: 'asc' | 'desc' }): Promise<Paginado<AlunoDaTurma>> {
  return (await api.get(`/turmas/${turmaId}/alunos`, { params: filtros })).data;
}

export interface AulaDoPainel { id: number; titulo: string; modulo: string; concluiram: number; total: number; mediaAcerto: number | null; tentativasQuiz: number }
export interface PainelTurma {
  turma: { id: number; nome: string };
  totalAlunos: number;
  ativosUltimos7Dias: number;
  xpMedio: number;
  parados: Array<{ id: number; nome: string; apelido: string | null; ultimaAtividade: string | null; diasParado: number | null }>;
  aulas: AulaDoPainel[];
  aulasComMaisErros: AulaDoPainel[];
}

export async function obterPainelTurma(turmaId: number): Promise<PainelTurma> {
  return (await api.get(`/turmas/${turmaId}/painel`)).data;
}

/** Link de redefinição de uso único, para entregar direto ao aluno. */
export async function redefinirAcessoAluno(turmaId: number, alunoId: number): Promise<{ reset_token: string; expires_at: string }> {
  return (await api.post(`/turmas/${turmaId}/alunos/${alunoId}/redefinicao-acesso`)).data;
}

/** Convites de uso único ligados à turma; o token só aparece nesta resposta. */
export async function criarConvitesEmLote(turmaId: number, quantidade: number): Promise<{ turma: { id: number; nome: string }; convites: Array<{ token: string; expira_em: string | null }> }> {
  const response = await api.post(`/turmas/${turmaId}/convites-em-lote`, { quantidade });
  invalidateAdminResources(undefined, 'invitations', 'audit-events');
  return response.data;
}

/** Linha da planilha de alunos como o servidor leu; `motivos` explica inválidas e duplicadas. */
export interface LinhaImportacao {
  linha: number;
  nome: string;
  apelido: string | null;
  data_nascimento: string | null;
  /** E-mail do responsável já mascarado pelo servidor (m***@dominio). */
  email_responsavel?: string | null;
  situacao: 'valida' | 'invalida' | 'duplicada';
  motivos: string[];
  /** Alertas que não impedem a criação, como nome que já existe em outra turma da escola. */
  avisos?: string[];
}

export interface PreviaImportacao {
  turma: { id: number; nome: string };
  total: number;
  validas: number;
  invalidas: number;
  duplicadas: number;
  /** Linhas prontas cujo nome já existe entre os alunos da escola (só aviso). */
  ja_na_escola: number;
  /** Amarra a confirmação a esta prévia: se a turma ou o arquivo mudarem, o servidor recusa. */
  assinatura: string;
  linhas: LinhaImportacao[];
}

/** Acesso de um aluno criado pela planilha; o token só aparece nesta resposta. */
export interface AcessoImportado {
  id: number;
  nome: string;
  apelido: string | null;
  login_code: string;
  token: string;
  expira_em: string;
}

export const IMPORTACAO_MAX_BYTES = 200 * 1024;

export async function previaImportacaoAlunos(turmaId: number, arquivo: string): Promise<PreviaImportacao> {
  return (await api.post(`/turmas/${turmaId}/importacao-alunos/previa`, { arquivo })).data;
}

export async function confirmarImportacaoAlunos(turmaId: number, arquivo: string, assinatura: string, empresaId?: number): Promise<{ turma: { id: number; nome: string }; criados: number; ignoradas: number; responsaveis?: number; acessos: AcessoImportado[] }> {
  const response = await api.post(`/turmas/${turmaId}/importacao-alunos`, { arquivo, assinatura });
  mudou(empresaId);
  return response.data;
}

export function baixarModeloImportacao(turmaId: number): Promise<void> {
  return baixarCsv(`/turmas/${turmaId}/importacao-alunos/modelo`);
}

/** R9: planilha da turma para o sistema da escola (`classroom`, `moodle` ou `frequencia`). */
export function exportarParaEscola(turmaId: number, formato: 'classroom' | 'moodle' | 'frequencia', params: Record<string, string>): Promise<void> {
  return baixarArquivo(`/turmas/${turmaId}/exportar/${formato}`, params);
}
