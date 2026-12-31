import type { Papel as PapelDeConta } from '@/lib/papeis';
import { invalidatePrefix } from '@/lib/queryCache';
import { invalidateAdminResources } from '@/lib/adminCache';
import { api } from './api';

export interface Convite {
  id: number;
  email: string | null;
  expires_at: string;
  max_uses: number;
  uses: number;
  role: PapelDeConta;
  registration_mode: 'legacy_email' | 'school_student';
  status: 'ativo' | 'utilizado' | 'expirado' | 'revogado';
  created_at: string;
}

export interface UsuarioEmpresa {
  id: number;
  name: string;
  email: string | null;
  username: string | null;
  phone: string | null;
  login_method: 'email' | 'school_code' | 'username';
  role: string;
  level: number;
  active: boolean;
  nickname: string | null;
  nickname_pending: string | null;
  nickname_request_status: 'none' | 'pending' | 'approved' | 'rejected';
  /** App autenticador cadastrado (contas de gestão). */
  mfa_ativo?: boolean;
  /** MFA redefinido pela gestão da plataforma, aguardando o recadastro pelo link. */
  mfa_recuperacao_pendente?: boolean;
  /** Turma do aluno (listagem paginada); `null` sem turma. */
  turma?: { id: number; nome: string } | null;
  /** Empresa (instituição) à qual o usuário está vinculado; vem só na ficha. */
  empresa?: { id: number; nome: string } | null;
}

export interface ConvitePublico {
  empresa_nome: string;
  email: string | null;
  expires_at: string;
  role: PapelDeConta;
  registration_mode: 'legacy_email' | 'school_student';
}

export interface ApelidosPendentesPaginados {
  items: UsuarioEmpresa[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export type UsuariosPaginados = ApelidosPendentesPaginados;

export type UpdateAdminUser = Partial<Pick<UsuarioEmpresa, 'name' | 'email' | 'nickname' | 'level' | 'username' | 'phone'>> & { role?: 'user' | 'admin' | 'teacher' | 'coordinator' };
export async function obterPropriosDadosPlataforma(id: number): Promise<UsuarioEmpresa> {
  return (await api.get(`/platform/admin/usuarios/${id}`)).data;
}
export async function atualizarUsuarioAdministrativo(id: number, data: UpdateAdminUser, empresaId?: number, platform = false): Promise<UsuarioEmpresa> {
  const path = platform && !empresaId ? `/platform/admin/usuarios/${id}` : `${empresaPath(empresaId)}/usuarios/${id}`;
  const result = await api.put(path, data);
  invalidateAdminResources(empresaId, 'users', 'nicknames', 'audit-events', 'summary');
  return result.data;
}

export interface ResumoAdministrativo {
  empresasTotal?: number;
  usuariosAtivos: number;
  alunosAtivos: number;
  usuariosInativos: number;
  apelidosPendentes: number;
  convitesAtivos: number;
  alunosComAulaConcluida: number;
  aulasConcluidas: number;
  alunosComConclusaoRecente: number;
  conclusoesPorDia: Array<{ dia: string; total: number }>;
  atualizadoEm: string;
}

function empresaPath(empresaId?: number) {
  return empresaId
    ? `/platform/admin/empresas/${empresaId}`
    : '/admin/empresa';
}

/** Ordenação pelo cabeçalho da grid (`ordenar` + `direcao`), quando escolhida. */
function definirOrdenacao(params: URLSearchParams, options: { ordenar?: string; direcao?: string }) {
  if (options.ordenar && options.direcao) { params.set('ordenar', options.ordenar); params.set('direcao', options.direcao); }
}

export async function listarUsuarios(
  options: { page: number; pageSize?: number; search?: string; status?: 'active' | 'inactive' | 'management'; sort?: 'asc' | 'desc'; ordenar?: string; direcao?: string; papel?: 'user' | 'teacher' | 'coordinator' | 'admin' | 'support'; turma?: number | 'nenhuma' },
  empresaId?: number,
): Promise<UsuariosPaginados> {
  const params = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize ?? 25),
  });
  if (options.search?.trim()) params.set('search', options.search.trim());
  if (options.status) params.set('status', options.status);
  if (options.sort) params.set('sort', options.sort);
  definirOrdenacao(params, options);
  if (options.papel) params.set('papel', options.papel);
  if (options.turma !== undefined) params.set('turma', String(options.turma));
  const response = await api.get(`${empresaPath(empresaId)}/usuarios?${params}`);
  return response.data;
}

export async function obterUsuario(usuarioId: number, empresaId?: number): Promise<UsuarioEmpresa> {
  const response = await api.get(`${empresaPath(empresaId)}/usuarios/${usuarioId}`);
  return response.data;
}

export async function obterResumoAdministrativo(empresaId?: number, platform = false): Promise<ResumoAdministrativo> {
  const response = await api.get(platform ? '/platform/admin/resumo' : `${empresaPath(empresaId)}/resumo`);
  return response.data;
}

export async function listarApelidosPendentes(
  options: { page: number; pageSize?: number; search?: string; sort?: 'default' | 'asc' | 'desc'; ordenar?: string; direcao?: string },
  empresaId?: number,
): Promise<ApelidosPendentesPaginados> {
  const params = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize ?? 25),
  });
  if (options.search?.trim()) params.set('search', options.search.trim());
  if (options.sort) params.set('sort', options.sort);
  definirOrdenacao(params, options);
  const response = await api.get(`${empresaPath(empresaId)}/apelidos-pendentes?${params}`);
  return response.data;
}

export interface ConvitesPaginados {
  items: Convite[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export async function listarConvites(
  options: { page: number; pageSize?: number; search?: string; sort?: 'asc' | 'desc'; ordenar?: string; direcao?: string },
  empresaId?: number,
): Promise<ConvitesPaginados> {
  const params = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize ?? 25),
    sort: options.sort ?? 'desc',
  });
  if (options.search?.trim()) params.set('search', options.search.trim());
  definirOrdenacao(params, options);
  const response = await api.get(`${empresaPath(empresaId)}/convites/paginados?${params}`);
  return response.data;
}

export async function criarConvite(
  data: { email?: string; validade_dias: number; max_uses: number; administrador?: boolean; registration_mode?: 'legacy_email' | 'school_student'; papel?: 'user' | 'teacher' | 'coordinator' | 'admin' | 'support'; turma_id?: number },
  empresaId?: number,
) {
  const response = await api.post(`${empresaPath(empresaId)}/convites`, data);
  invalidateAdminResources(empresaId, 'invitations', 'summary', 'audit-events');
  return response.data as { convite: Convite; token: string };
}

export async function revogarConvite(id: number, empresaId?: number): Promise<Convite> {
  const response = await api.post(`${empresaPath(empresaId)}/convites/${id}/revogar`);
  invalidateAdminResources(empresaId, 'invitations', 'summary', 'audit-events');
  return response.data;
}

export async function consultarConvite(token: string): Promise<ConvitePublico> {
  const response = await api.post('/convites/consultar', { token });
  return response.data;
}

export async function concluirCadastroConvite(token: string, data: { name: string; nickname?: string; email?: string; username?: string; phone?: string; birth_date?: string; password?: string }) {
  const response = await api.post('/convites/cadastro', { ...data, token });
  return response.data as { sucesso: boolean; mensagem: string; username?: string; login_code?: string };
}

export async function aprovarApelido(usuarioId: number, empresaId?: number): Promise<UsuarioEmpresa> {
  const response = await api.post(`${empresaPath(empresaId)}/usuarios/${usuarioId}/apelido/aprovar`);
  invalidateAdminResources(empresaId, 'users', 'nicknames', 'summary', 'audit-events');
  return response.data;
}

export async function rejeitarApelido(usuarioId: number, empresaId?: number): Promise<UsuarioEmpresa> {
  const response = await api.post(`${empresaPath(empresaId)}/usuarios/${usuarioId}/apelido/rejeitar`);
  invalidateAdminResources(empresaId, 'users', 'nicknames', 'summary', 'audit-events');
  return response.data;
}

export async function inativarUsuario(usuarioId: number, motivo: string, empresaId?: number): Promise<UsuarioEmpresa> {
  const response = await api.post(`${empresaPath(empresaId)}/usuarios/${usuarioId}/inativar`, { motivo });
  invalidateAdminResources(empresaId, 'users', 'nicknames', 'summary', 'audit-events');
  return response.data;
}

export async function reativarUsuario(usuarioId: number, motivo: string, empresaId?: number): Promise<UsuarioEmpresa> {
  const response = await api.post(`${empresaPath(empresaId)}/usuarios/${usuarioId}/reativar`, { motivo });
  invalidateAdminResources(empresaId, 'users', 'nicknames', 'summary', 'audit-events');
  return response.data;
}

export interface ResultadoLote {
  alterados: number[];
  falhas: { id: number; motivo: string }[];
}

/** Inativa ou reativa vários usuários da própria instituição de uma vez (até 100). */
export async function alterarStatusEmLote(ids: number[], ativar: boolean, motivo: string, plataforma = false): Promise<ResultadoLote> {
  const response = await api.post(plataforma ? '/platform/admin/usuarios-lote/status' : '/admin/empresa/usuarios-lote/status', { ids, ativar, motivo });
  invalidateAdminResources(undefined, 'users', 'nicknames', 'summary', 'audit-events');
  // Na plataforma o lote pode tocar várias escolas: as telas abertas por empresa também recarregam.
  if (plataforma) invalidatePrefix('admin:company');
  return response.data;
}

/**
 * Só gestão da plataforma: redefine o MFA do usuário com o código atual do app de quem
 * pede. O usuário recebe por e-mail um link de uso único para cadastrar o app de novo.
 */
export async function recuperarMfaUsuario(empresaId: number, usuarioId: number, code: string): Promise<{ message: string; expiresInMinutes: number }> {
  const response = await api.post(`/platform/admin/empresas/${empresaId}/usuarios/${usuarioId}/mfa/recuperar`, { code });
  invalidateAdminResources(empresaId, 'users', 'audit-events');
  return response.data;
}

export async function emitirLinkRedefinicaoAluno(usuarioId: number, empresaId?: number): Promise<{ reset_token: string; expires_at: string }> {
  const response = await api.post(`${empresaPath(empresaId)}/usuarios/${usuarioId}/redefinicao-acesso`);
  invalidateAdminResources(empresaId, 'audit-events');
  return response.data;
}
