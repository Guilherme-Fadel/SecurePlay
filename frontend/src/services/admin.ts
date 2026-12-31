import { invalidateAdminCompanies, invalidateAdminResources } from '@/lib/adminCache';
import { api } from "@/services/api";
import { EmpresaPaleta } from "./me";
import type { CompanyParameters } from "@/config/features";
import type { CompanyRegistrationData } from './companyRegistration';

export interface TemaEmpresa {
  nome: string;
  logo_url: string | null;
  logo_preview_url: string | null;
  paleta: EmpresaPaleta | null;
}

export interface EmpresaAdministravel extends Omit<TemaEmpresa, 'logo_preview_url'> {
  id: number;
}

export interface EmpresaCriadaComAdministrador {
  empresa: EmpresaAdministravel;
  token: string;
}

export interface EmpresasPaginadas {
  items: EmpresaAdministravel[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface RegistroAuditoriaEmpresa {
  id: number;
  created_at: string;
  alterado_por: { id: number; name: string; email: string | null } | null;
  configuracoes_alteradas: number;
}

export interface AuditoriaPaginada {
  items: RegistroAuditoriaEmpresa[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface EventoAuditoria { id: number; acao: string; alvo_tipo: string; alvo_id: number | null; detalhes: Record<string, unknown> | null; created_at: string; ator: { id: number; name: string; email: string | null } | null; }
export interface EventosAuditoriaPaginados { items: EventoAuditoria[]; page: number; pageSize: number; total: number; totalPages: number; }

export type SchoolPilotStatus = 'planned' | 'active' | 'paused' | 'completed' | 'converted' | 'cancelled';
export interface SchoolPilotContact {
  id: number;
  name: string;
  email: string | null;
  active: boolean;
}
export interface SchoolPilot {
  id: number;
  empresaId: number;
  contactAdminUserId: number | null;
  contactAdmin: SchoolPilotContact | null;
  objective: string;
  status: SchoolPilotStatus;
  startDate: string | null;
  agreedEndDate: string | null;
  nextWeeklyMeetingAt: string | null;
  nextAction: string | null;
  nextActionAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface SchoolPilotsResponse {
  items: SchoolPilot[];
  contacts: SchoolPilotContact[];
}
export type SaveSchoolPilot = Pick<SchoolPilot, 'objective' | 'status'> &
  Partial<Pick<SchoolPilot, 'contactAdminUserId' | 'startDate' | 'agreedEndDate' | 'nextWeeklyMeetingAt' | 'nextAction' | 'nextActionAt'>>;

export async function listarPilotosDaEmpresa(empresaId: number): Promise<SchoolPilotsResponse> {
  const response = await api.get(`/platform/admin/empresas/${empresaId}/pilotos`);
  return response.data;
}

export async function obterPilotoDaEmpresa(empresaId: number, pilotId: number): Promise<SchoolPilot> {
  return (await api.get(`/platform/admin/empresas/${empresaId}/pilotos/${pilotId}`)).data;
}

export async function listarPilotosPaginados(empresaId: number, page: number, ordenacao: { ordenar?: string; direcao?: string } = {}): Promise<SchoolPilotsResponse & { total: number; totalPages: number }> {
  return (await api.get(`/platform/admin/empresas/${empresaId}/pilotos/paginados`, { params: { page, ...ordenacao } })).data;
}

export async function buscarContatosDePilotos(empresaId: number, search: string, page: number): Promise<{ items: SchoolPilotContact[]; totalPages: number }> {
  return (await api.get(`/platform/admin/empresas/${empresaId}/pilotos/contatos`, { params: { search, page } })).data;
}

export async function criarPilotoDaEmpresa(empresaId: number, data: SaveSchoolPilot): Promise<SchoolPilot> {
  const response = await api.post(`/platform/admin/empresas/${empresaId}/pilotos`, data);
  invalidateAdminResources(empresaId, 'pilots', 'audit-events');
  return response.data;
}

export async function atualizarPilotoDaEmpresa(empresaId: number, pilotId: number, data: SaveSchoolPilot): Promise<SchoolPilot> {
  const response = await api.put(`/platform/admin/empresas/${empresaId}/pilotos/${pilotId}`, data);
  invalidateAdminResources(empresaId, 'pilots', 'audit-events');
  return response.data;
}

function empresaPath(empresaId?: number) {
  return empresaId ? `/platform/admin/empresas/${empresaId}` : "/admin/empresa";
}

export async function listarEmpresas(): Promise<EmpresaAdministravel[]> {
  const response = await api.get("/platform/admin/empresas");
  return response.data;
}

export async function listarEmpresasPaginadas(filters: {
  page: number;
  pageSize?: number;
  search?: string;
  sort?: 'asc' | 'desc';
  ordenar?: string;
  direcao?: string;
}): Promise<EmpresasPaginadas> {
  const params = new URLSearchParams({
    page: String(filters.page),
    pageSize: String(filters.pageSize ?? 25),
    sort: filters.sort ?? 'asc',
  });
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  if (filters.ordenar && filters.direcao) { params.set('ordenar', filters.ordenar); params.set('direcao', filters.direcao); }
  const response = await api.get(`/platform/admin/empresas/paginadas?${params}`);
  return response.data;
}

export async function criarEmpresa(data: {
  nome: string;
  email_administrador: string;
  cadastro: CompanyRegistrationData;
}): Promise<EmpresaCriadaComAdministrador> {
  const response = await api.post("/platform/admin/empresas", data);
  invalidateAdminCompanies();
  return response.data;
}

export async function getTema(empresaId?: number): Promise<TemaEmpresa> {
  const response = await api.get(`${empresaPath(empresaId)}/tema`);
  return response.data;
}

export async function getCompanyParameters(
  empresaId?: number,
): Promise<CompanyParameters> {
  const response = await api.get(`${empresaPath(empresaId)}/parametros`);
  return response.data;
}

export async function listarAuditoriaEmpresa(
  empresaId: number,
  page: number,
  pageSize = 25,
  ordenacao: { ordenar?: string; direcao?: string } = {},
): Promise<AuditoriaPaginada> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (ordenacao.ordenar && ordenacao.direcao) { params.set('ordenar', ordenacao.ordenar); params.set('direcao', ordenacao.direcao); }
  const response = await api.get(`/platform/admin/empresas/${empresaId}/auditoria?${params}`);
  return response.data;
}

export interface FiltrosEventos { acao?: string; pessoa?: string; de?: string; ate?: string }

export async function listarEventosAuditoriaEmpresa(
  empresaId: number,
  page: number,
  pageSize = 25,
  filtros: FiltrosEventos = {},
  ordenacao: { ordenar?: string; direcao?: string } = {},
): Promise<EventosAuditoriaPaginados> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (ordenacao.ordenar && ordenacao.direcao) { params.set('ordenar', ordenacao.ordenar); params.set('direcao', ordenacao.direcao); }
  for (const [chave, valor] of Object.entries(filtros)) if (valor?.trim()) params.set(chave, valor.trim());
  const response = await api.get(`/platform/admin/empresas/${empresaId}/auditoria/eventos?${params}`);
  return response.data;
}

export async function updateCompanyParameters(
  data: CompanyParameters,
  empresaId?: number,
): Promise<CompanyParameters> {
  const response = await api.put(`${empresaPath(empresaId)}/parametros`, data);
  invalidateAdminResources(empresaId, 'parameters', 'audit-settings');
  return response.data;
}

export async function updateCompanySettings(
  empresaId: number,
  data: {
    nome?: string;
    cadastro?: Partial<CompanyRegistrationData>;
    paleta?: EmpresaPaleta;
    logo_url?: string | null;
    parametros?: CompanyParameters;
  },
): Promise<{ tema: TemaEmpresa; parametros: CompanyParameters; cadastro?: CompanyRegistrationData }> {
  const response = await api.put(
    `/platform/admin/empresas/${empresaId}/configuracoes`,
    data,
  );
  invalidateAdminResources(empresaId, 'theme', 'parameters', 'audit-settings', 'registration', 'audit-events');
  invalidateAdminCompanies();
  return response.data;
}

export async function updateTema(
  data: { paleta?: EmpresaPaleta; logo_url?: string | null },
  empresaId?: number,
): Promise<TemaEmpresa> {
  const response = await api.put(`${empresaPath(empresaId)}/tema`, data);
  invalidateAdminResources(empresaId, 'theme', 'audit-settings');
  invalidateAdminCompanies();
  return response.data;
}

export async function presignLogo(
  contentType: string,
  empresaId?: number,
): Promise<{ uploadUrl: string; fields: Record<string, string>; key: string }> {
  const response = await api.post(`${empresaPath(empresaId)}/logo/presign`, {
    contentType,
  });
  return response.data;
}
