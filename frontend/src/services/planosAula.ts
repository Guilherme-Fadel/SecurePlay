import { api } from './api';
import type { HabilidadeBncc } from './bncc';
import type { Pagina } from './jogosAdmin';

/** Biblioteca de planos (P6): o professor escreve planos de módulo e de aula e vincula nas turmas dele. */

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

/** Material para imprimir: PDF até 10 MB ou imagem até 5 MB (o servidor confere de novo na política e ao salvar). */
export const MATERIAL_ACEITO = {
  tipos: { 'application/pdf': 10 * 1024 * 1024, 'image/png': 5 * 1024 * 1024, 'image/jpeg': 5 * 1024 * 1024, 'image/webp': 5 * 1024 * 1024 } as Record<string, number>,
  rotulo: 'PDF até 10 MB, ou imagem PNG, JPG ou WebP até 5 MB',
};

/** Envia o material ao bucket por POST assinado e devolve a chave a gravar no plano (o servidor confere ao salvar). */
export async function enviarMaterialPlano(arquivo: File): Promise<string> {
  const limite = MATERIAL_ACEITO.tipos[arquivo.type];
  if (!limite) throw new Error(`Envie ${MATERIAL_ACEITO.rotulo}.`);
  if (arquivo.size > limite) throw new Error(`O arquivo passa do limite (${MATERIAL_ACEITO.rotulo}).`);
  const { uploadUrl, fields, chave } = (await api.post('/planos/materiais', { contentType: arquivo.type })).data as {
    uploadUrl: string; fields: Record<string, string>; chave: string;
  };
  const form = new FormData();
  Object.entries(fields).forEach(([nome, valor]) => form.append(nome, valor));
  form.append('file', arquivo);
  if (!(await fetch(uploadUrl, { method: 'POST', body: form })).ok) throw new Error('Não foi possível enviar o material.');
  return chave;
}

export type TipoPlano = 'modulo' | 'aula';
export const TITULO_PLANO_MAX = 120;
export const NOME_TIPO: Record<TipoPlano, string> = { modulo: 'Plano de módulo', aula: 'Plano de aula' };

export type MaterialComLink = { id: string; nome: string; tipo: 'pdf' | 'imagem'; url: string | null };
type Ref = { id: number; titulo: string };

/** O plano como se lê e imprime (na biblioteca e na turma). */
export interface LeituraPlano {
  duracao_minutos: number;
  objetivo: string;
  roteiro: PassoRoteiro[];
  atividade_offline: string;
  perguntas: string[];
  materiais: MaterialComLink[];
  bncc: Array<Pick<HabilidadeBncc, 'id' | 'codigo' | 'descricao' | 'eixo'>>;
}

export interface PlanoResumo {
  id: number; titulo: string; tipo: TipoPlano; modulo: Ref; aula: Ref | null;
  autor: { id: number; nome: string } | null; meu: boolean; turmas: number; updated_at: string | null;
}

export interface PlanoDetalhe {
  id: number; titulo: string; tipo: TipoPlano; modulo: Ref; aula: Ref | null;
  autor: { id: number; nome: string } | null; meu: boolean; pode_excluir: boolean;
  revisao: number; updated_at: string; documento: PlanoAulaDocumento; leitura: LeituraPlano;
  bncc: HabilidadeBncc[]; turmas: Array<{ id: number; nome: string }>;
}

export interface ModuloDoCatalogo { id: number; titulo: string; aulas: Ref[] }

export interface TurmaParaVincular {
  id: number; nome: string; ano_letivo: number; elegivel: boolean; vinculada: boolean; outro_plano: Ref | null;
}

export const listarPlanos = async (filtros: { tipo: TipoPlano; de: 'meus' | 'escola'; busca: string; page: number; ordenacao?: { coluna: string; direcao: 'asc' | 'desc' } | null }): Promise<Pagina<PlanoResumo>> =>
  (await api.get('/planos', { params: { tipo: filtros.tipo, de: filtros.de, page: filtros.page, ...(filtros.busca.trim() ? { busca: filtros.busca.trim() } : {}), ...(filtros.ordenacao ? { ordenar: filtros.ordenacao.coluna, direcao: filtros.ordenacao.direcao } : {}) } })).data;

export const catalogoDosPlanos = async (): Promise<ModuloDoCatalogo[]> => (await api.get('/planos/catalogo')).data;

export const habilidadesParaPlanos = async (busca: string, page: number): Promise<Pagina<HabilidadeBncc>> =>
  (await api.get('/planos/bncc', { params: { ...(busca.trim() ? { busca: busca.trim() } : {}), page } })).data;

export const obterPlano = async (id: number): Promise<PlanoDetalhe> => (await api.get(`/planos/${id}`)).data;

export const criarPlano = async (dados: { tipo: TipoPlano; modulo_id: number; aula_id: number | null; titulo: string; documento: PlanoAulaDocumento }): Promise<{ id: number; revisao: number }> =>
  (await api.post('/planos', dados)).data;

export const salvarPlano = async (id: number, dados: { revisao: number; titulo: string; documento: PlanoAulaDocumento }): Promise<{ id: number; revisao: number }> =>
  (await api.put(`/planos/${id}`, dados)).data;

export const excluirPlano = async (id: number): Promise<void> => { await api.delete(`/planos/${id}`); };

export const duplicarPlano = async (id: number): Promise<{ id: number }> => (await api.post(`/planos/${id}/duplicar`)).data;

export const turmasDoPlano = async (id: number): Promise<{ pode_vincular: boolean; turmas: TurmaParaVincular[] }> =>
  (await api.get(`/planos/${id}/turmas`)).data;

/** 409 com `conflitos` quando a turma já usa outro plano no mesmo módulo/aula; `substituir` troca. */
export const vincularTurmas = async (id: number, turmaIds: number[], substituir = false): Promise<{ vinculadas: number }> =>
  (await api.put(`/planos/${id}/turmas`, { turmaIds, substituir })).data;

/** Planos vinculados à turma: um por módulo (`tipo: modulo`) e um por aula (`tipo: aula`). */
export interface PlanosDaTurma {
  pode_desvincular: boolean;
  pode_criar: boolean;
  planos: Array<{ tipo: TipoPlano; alvo_id: number; plano_id: number; titulo: string; autor: string | null; meu: boolean; updated_at: string | null }>;
}

export interface PlanoNaTurma extends LeituraPlano {
  id: number; titulo: string; tipo: TipoPlano; turma: { id: number; nome: string }; modulo: Ref; aula: Ref | null;
  autor: string | null; meu: boolean; updated_at: string;
}

export const listarPlanosDaTurma = async (turmaId: number): Promise<PlanosDaTurma> => (await api.get(`/turmas/${turmaId}/planos`)).data;

export const obterPlanoNaTurma = async (turmaId: number, planoId: number): Promise<PlanoNaTurma> =>
  (await api.get(`/turmas/${turmaId}/planos/${planoId}`)).data;

/** Tira o plano da turma; ele continua na biblioteca de quem escreveu. */
export const desvincularPlano = async (turmaId: number, planoId: number): Promise<void> => { await api.delete(`/turmas/${turmaId}/planos/${planoId}`); };
