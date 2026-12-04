import { invalidateAdminResources } from '@/lib/adminCache';
import { api } from './api';

export type StatusConsentimento = 'nao_exigido' | 'pendente' | 'confirmado' | 'revogado';

export interface PrivacidadeUsuario {
  role: string;
  termos_versao: string | null;
  termos_aceitos_em: string | null;
  consentimento_status: StatusConsentimento;
  consentimento_origem: string | null;
  consentimento_registrado_em: string | null;
  consentimento_observacao: string | null;
  anonimizado_em: string | null;
}

/** Gestão da plataforma age em qualquer instituição; o administrador, só na sua. */
const base = (empresaId?: number) => (empresaId ? '/platform/admin/usuarios' : '/admin/empresa/usuarios');

export async function obterPrivacidadeUsuario(usuarioId: number, empresaId?: number): Promise<PrivacidadeUsuario> {
  const response = await api.get<PrivacidadeUsuario>(`${base(empresaId)}/${usuarioId}/privacidade`);
  return response.data;
}

export async function exportarDadosUsuario(usuarioId: number, empresaId?: number): Promise<unknown> {
  const response = await api.get(`${base(empresaId)}/${usuarioId}/dados`);
  invalidateAdminResources(empresaId, 'audit-events');
  return response.data;
}

export async function registrarConsentimento(usuarioId: number, status: StatusConsentimento, observacao: string, empresaId?: number): Promise<void> {
  await api.post(`${base(empresaId)}/${usuarioId}/consentimento`, { status, observacao: observacao.trim() || undefined });
  invalidateAdminResources(empresaId, 'users', 'audit-events');
}

export async function anonimizarUsuario(usuarioId: number, motivo: string, empresaId?: number): Promise<void> {
  await api.post(`${base(empresaId)}/${usuarioId}/anonimizar`, { motivo });
  invalidateAdminResources(empresaId, 'users', 'nicknames', 'summary', 'audit-events');
}
