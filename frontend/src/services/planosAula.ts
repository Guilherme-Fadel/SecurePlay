import { api } from './api';
import type { HabilidadeBncc } from './bncc';
import type { ErroDocumento } from './adminAulas';

/** Plano de aula por módulo (P6): a plataforma escreve o da SecurePlay; professor, coordenação e direção adaptam para a turma. */

export interface PassoRoteiro { id: string; titulo: string; minutos: number; descricao: string }
export interface MaterialPlano { id: string; nome: string; arquivo: string | null }

export interface PlanoAulaDocumento {
  schema: 1;
  objetivo: string;
  roteiro: PassoRoteiro[];
  atividade_offline: string;
  perguntas: string[];
  materiais: MaterialPlano[];
  bncc: number[];
}

export const planoVazio = (): PlanoAulaDocumento => ({ schema: 1, objetivo: '', roteiro: [], atividade_offline: '', perguntas: [], materiais: [], bncc: [] });

/** Mesmos limites do backend (plano-aula.contrato.ts). */
export const PLANO_LIMITES = { objetivo: 600, passos: 15, tituloPasso: 120, descricaoPasso: 2000, minutosMax: 240, atividadeOffline: 4000, perguntas: 15, pergunta: 300, materiais: 10, nomeMaterial: 120 } as const;

export interface PlanoAulaAdmin {
  modulo: { id: number; titulo: string };
  rascunho: { revisao: number; documento: PlanoAulaDocumento; updated_at: string; pendencias: ErroDocumento[]; bncc: HabilidadeBncc[] } | null;
  publicada: { numero: number; publicado_em: string; documento: PlanoAulaDocumento; bncc: HabilidadeBncc[] } | null;
}

const admin = (moduloId: number) => `/platform/admin/conteudo/modulos/${moduloId}/plano-aula`;

export const obterPlanoAdmin = async (moduloId: number): Promise<PlanoAulaAdmin> => (await api.get(admin(moduloId))).data;

export const salvarPlanoRascunho = async (moduloId: number, revisao: number, documento: PlanoAulaDocumento): Promise<{ revisao: number; updated_at: string; pendencias: ErroDocumento[] }> =>
  (await api.put(`${admin(moduloId)}/rascunho`, { revisao, documento })).data;

export const descartarPlanoRascunho = async (moduloId: number): Promise<void> => { await api.delete(`${admin(moduloId)}/rascunho`); };

export const publicarPlano = async (moduloId: number, revisao: number): Promise<{ numero: number }> =>
  (await api.post(`${admin(moduloId)}/publicar`, { revisao })).data;

/** Material para imprimir: PDF até 10 MB ou imagem até 5 MB (o servidor confere de novo na política e ao publicar). */
export const MATERIAL_ACEITO = {
  tipos: { 'application/pdf': 10 * 1024 * 1024, 'image/png': 5 * 1024 * 1024, 'image/jpeg': 5 * 1024 * 1024, 'image/webp': 5 * 1024 * 1024 } as Record<string, number>,
  rotulo: 'PDF até 10 MB, ou imagem PNG, JPG ou WebP até 5 MB',
};

/** Envia o material ao bucket pelo mesmo POST assinado do construtor e devolve a chave a gravar no plano. */
export async function enviarMaterialPlano(moduloId: number, arquivo: File): Promise<string> {
  const limite = MATERIAL_ACEITO.tipos[arquivo.type];
  if (!limite) throw new Error(`Envie ${MATERIAL_ACEITO.rotulo}.`);
  if (arquivo.size > limite) throw new Error(`O arquivo passa do limite (${MATERIAL_ACEITO.rotulo}).`);
  const { uploadUrl, fields, chave } = (await api.post(`${admin(moduloId)}/material`, { contentType: arquivo.type })).data as {
    uploadUrl: string; fields: Record<string, string>; chave: string;
  };
  const form = new FormData();
  Object.entries(fields).forEach(([nome, valor]) => form.append(nome, valor));
  form.append('file', arquivo);
  if (!(await fetch(uploadUrl, { method: 'POST', body: form })).ok) throw new Error('Não foi possível enviar o material.');
  return chave;
}

/** Plano como a turma vê: o adaptado pela turma, senão o da SecurePlay; materiais em links temporários. */
export interface PlanoAulaTurma {
  turma: { id: number; nome: string };
  modulo: { id: number; titulo: string };
  origem: 'turma' | 'secureplay';
  numero: number | null;
  publicado_em: string | null;
  adaptado_em: string | null;
  tem_plano_secureplay: boolean;
  pode_editar: boolean;
  duracao_minutos: number;
  objetivo: string;
  roteiro: PassoRoteiro[];
  atividade_offline: string;
  perguntas: string[];
  materiais: Array<{ id: string; nome: string; tipo: 'pdf' | 'imagem'; url: string | null }>;
  bncc: Array<Pick<HabilidadeBncc, 'id' | 'codigo' | 'descricao' | 'eixo'>>;
}

export interface PlanosDaTurma {
  pode_editar: boolean;
  modulos: Array<{ modulo_id: number; numero: number | null; publicado_em: string | null; adaptado_em: string | null }>;
}

export const listarPlanosTurma = async (turmaId: number): Promise<PlanosDaTurma> =>
  (await api.get(`/turmas/${turmaId}/planos-aula`)).data;

export const obterPlanoTurma = async (turmaId: number, moduloId: number): Promise<PlanoAulaTurma> =>
  (await api.get(`/turmas/${turmaId}/planos-aula/${moduloId}`)).data;

/** Ponto de partida do editor da turma: o plano da turma, senão cópia do da SecurePlay, senão vazio. */
export interface EdicaoPlanoTurma {
  turma: { id: number; nome: string };
  modulo: { id: number; titulo: string };
  origem: 'turma' | 'secureplay' | null;
  revisao: number;
  documento: PlanoAulaDocumento;
  materiais: Array<{ id: string; nome: string; tipo: 'pdf' | 'imagem'; url: string | null }>;
  bncc: HabilidadeBncc[];
  tem_plano_secureplay: boolean;
}

const daTurma = (turmaId: number, moduloId: number) => `/turmas/${turmaId}/planos-aula/${moduloId}`;

export const obterEdicaoPlanoTurma = async (turmaId: number, moduloId: number): Promise<EdicaoPlanoTurma> =>
  (await api.get(`${daTurma(turmaId, moduloId)}/edicao`)).data;

export const salvarPlanoTurma = async (turmaId: number, moduloId: number, revisao: number, documento: PlanoAulaDocumento): Promise<{ revisao: number; updated_at: string }> =>
  (await api.put(daTurma(turmaId, moduloId), { revisao, documento })).data;

/** Apaga o plano próprio: a turma volta a ver o da SecurePlay. */
export const restaurarPlanoTurma = async (turmaId: number, moduloId: number): Promise<void> => { await api.delete(daTurma(turmaId, moduloId)); };
