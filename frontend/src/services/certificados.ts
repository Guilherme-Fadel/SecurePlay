import { api } from './api';

/** Certificado de módulo como a API devolve ao próprio aluno e à gestão (texto puro, sem HTML). */
export interface Certificado {
  id: number;
  codigo: string;
  modulo_id: number;
  nome_aluno: string;
  turma_nome: string | null;
  escola_nome: string | null;
  modulo_titulo: string;
  concluido_em: string;
  emitido_em: string;
  revogado: boolean;
  revogado_em: string | null;
}

/** Verificação pública: só situação, módulo, escola, data e iniciais (LGPD). */
export interface VerificacaoCertificado {
  codigo: string;
  situacao: 'valido' | 'revogado';
  modulo: string;
  escola: string | null;
  concluido_em: string;
  iniciais: string;
}

export async function listarMeusCertificados(): Promise<Certificado[]> {
  return (await api.get<Certificado[]>('/meus-certificados')).data;
}

export async function obterMeuCertificado(id: number): Promise<Certificado> {
  return (await api.get<Certificado>(`/meus-certificados/${id}`)).data;
}

/** Emite na hora se o módulo já foi concluído (quem terminou antes do certificado existir). */
export async function obterCertificadoDoModulo(moduloId: number): Promise<Certificado> {
  return (await api.get<Certificado>(`/meus-certificados/modulo/${moduloId}`)).data;
}

export async function listarCertificadosDoAluno(usuarioId: number): Promise<Certificado[]> {
  return (await api.get<Certificado[]>(`/gestao/certificados/alunos/${usuarioId}`)).data;
}

export async function obterCertificadoNaGestao(id: number): Promise<Certificado> {
  return (await api.get<Certificado>(`/gestao/certificados/${id}`)).data;
}

export async function revogarCertificado(id: number): Promise<Certificado> {
  return (await api.post<Certificado>(`/gestao/certificados/${id}/revogar`)).data;
}

export async function verificarCertificado(codigo: string): Promise<VerificacaoCertificado> {
  return (await api.get<VerificacaoCertificado>(`/certificados/verificar/${encodeURIComponent(codigo)}`)).data;
}

/** Caminhos das telas do certificado: só id ou código na URL, nunca dados do aluno. */
export const rotasCertificado = {
  aluno: (id: number) => `/perfil/certificados/${id}`,
  gestao: (id: number) => `/admin/certificados/${id}`,
  verificar: (codigo?: string) => (codigo ? `/certificado/verificar/${encodeURIComponent(codigo)}` : '/certificado/verificar'),
};

/** "20 de novembro de 2026" no horário de Brasília. Aceita ISO completo ou AAAA-MM-DD. */
export function dataPorExtenso(valor: string): string {
  const data = /^\d{4}-\d{2}-\d{2}$/.test(valor) ? new Date(`${valor}T12:00:00-03:00`) : new Date(valor);
  return data.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' });
}
