import type { AulaDocumento, AulaDocumentoPublico, PerguntaQuiz } from '@/lib/aulaDocumento/contrato';
import { api } from './api';

/** Construtor de aulas (ADR 0004). Só `platform_admin`; o backend autoriza cada rota. */

const BASE = '/platform/admin/conteudo';

export type TipoAula = 'texto' | 'video' | 'quadrinho';

export interface ErroDocumento { caminho: string; mensagem: string }

export interface AulaResumoAdmin {
  id: number;
  title: string;
  type: TipoAula;
  order: number;
  section_name: string | null;
  xp: number;
  duration: number;
  active: boolean;
  formato_conteudo: 'legado' | 'blocos';
  publicada: boolean;
  rascunho_atualizado_em: string | null;
}

export interface ModuloAdmin {
  id: number;
  title: string;
  learning_path: string;
  difficulty: string;
  order: number;
  active: boolean;
  aulas: AulaResumoAdmin[];
}

export interface AulaMetadados {
  title: string;
  description: string;
  type: TipoAula;
  xp: number;
  duration: number;
  section_name: string;
}

export interface AulaDetalheAdmin {
  aula: AulaMetadados & { id: number; modulo_id: number; order: number; active: boolean; formato_conteudo: 'legado' | 'blocos'; description: string | null; section_name: string | null };
  rascunho: { revisao: number; documento: AulaDocumento; updated_at: string } | null;
  publicada: { numero: number; publicado_em: string; publicado_por_id: number | null } | null;
  pendencias: ErroDocumento[];
}

export interface VersaoAula { numero: number; status: 'publicada' | 'arquivada'; publicado_em: string; publicado_por_id: number | null }

export const listarModulosAdmin = async (): Promise<ModuloAdmin[]> => (await api.get(`${BASE}/modulos`)).data;

export const reordenarAulas = async (moduloId: number, aulaIds: number[]): Promise<void> => {
  await api.patch(`${BASE}/modulos/${moduloId}/ordem`, { aulaIds });
};

export const criarAula = async (dados: Pick<AulaMetadados, 'title' | 'type'> & { modulo_id: number; posicao?: number }): Promise<AulaDetalheAdmin> =>
  (await api.post(`${BASE}/aulas`, dados)).data;

export const detalheAula = async (id: number): Promise<AulaDetalheAdmin> => (await api.get(`${BASE}/aulas/${id}`)).data;

export const atualizarMetadados = async (id: number, dados: Partial<AulaMetadados>): Promise<AulaDetalheAdmin> =>
  (await api.patch(`${BASE}/aulas/${id}`, dados)).data;

export const excluirAula = async (id: number): Promise<void> => { await api.delete(`${BASE}/aulas/${id}`); };

export const salvarRascunho = async (id: number, revisao: number, documento: AulaDocumento): Promise<{ revisao: number; updated_at: string; pendencias: ErroDocumento[] }> =>
  (await api.put(`${BASE}/aulas/${id}/rascunho`, { revisao, documento })).data;

export const descartarRascunho = async (id: number): Promise<void> => { await api.delete(`${BASE}/aulas/${id}/rascunho`); };

export const publicarAula = async (id: number, revisao: number): Promise<{ numero: number }> =>
  (await api.post(`${BASE}/aulas/${id}/publicar`, { revisao })).data;

export const despublicarAula = async (id: number): Promise<void> => { await api.post(`${BASE}/aulas/${id}/despublicar`); };

export const versoesAula = async (id: number): Promise<VersaoAula[]> => (await api.get(`${BASE}/aulas/${id}/versoes`)).data;

export const restaurarVersao = async (id: number, numero: number): Promise<{ revisao: number }> =>
  (await api.post(`${BASE}/aulas/${id}/versoes/${numero}/restaurar`)).data;

export const previaAula = async (id: number): Promise<{ documento: AulaDocumentoPublico; quiz: PerguntaQuiz[] }> =>
  (await api.get(`${BASE}/aulas/${id}/previa`)).data;

/** Tipos e limites de mídia; o backend confere de novo na política do POST assinado. */
export const MIDIA_ACEITA = {
  imagem: { tipos: ['image/png', 'image/jpeg', 'image/webp'], maxBytes: 5 * 1024 * 1024, rotulo: 'PNG, JPG ou WebP até 5 MB' },
  video: { tipos: ['video/mp4'], maxBytes: 200 * 1024 * 1024, rotulo: 'MP4 até 200 MB' },
} as const;

export type TipoMidia = keyof typeof MIDIA_ACEITA;

/** Envia uma imagem ou vídeo da aula direto ao bucket. Devolve a chave a gravar no bloco. */
export async function enviarMidia(aulaId: number, tipo: TipoMidia, arquivo: File): Promise<string> {
  const regra = MIDIA_ACEITA[tipo];
  if (!(regra.tipos as readonly string[]).includes(arquivo.type)) throw new Error(`Envie ${regra.rotulo}.`);
  if (arquivo.size > regra.maxBytes) throw new Error(`O arquivo passa do limite (${regra.rotulo}).`);
  const { uploadUrl, fields, chave } = (await api.post(`${BASE}/aulas/${aulaId}/midia`, { tipo, contentType: arquivo.type })).data as {
    uploadUrl: string; fields: Record<string, string>; chave: string;
  };
  const form = new FormData();
  Object.entries(fields).forEach(([nome, valor]) => form.append(nome, valor));
  form.append('file', arquivo);
  const resposta = await fetch(uploadUrl, { method: 'POST', body: form });
  if (!resposta.ok) throw new Error('Não foi possível enviar o arquivo.');
  return chave;
}
