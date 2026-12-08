/**
 * Contrato do plano de aula de um módulo (P6), para o professor.
 *
 * Mesmas regras de segurança do documento de aula (ADR 0004): todo texto é
 * texto puro (o console mostra parágrafos e listas a partir dele, nunca HTML),
 * arquivos são só chaves do S3 do próprio módulo, resolvidas no servidor, e
 * campos desconhecidos são recusados.
 */
export const PLANO_AULA_SCHEMA = 1 as const;

export const PLANO_AULA_LIMITES = {
  documentoBytes: 64 * 1024,
  id: 32,
  objetivo: 600,
  passos: 15,
  tituloPasso: 120,
  descricaoPasso: 2000,
  minutosMin: 1,
  minutosMax: 240,
  atividadeOffline: 4000,
  perguntas: 15,
  pergunta: 300,
  materiais: 10,
  nomeMaterial: 120,
  bncc: 10,
} as const;

/** Tipos aceitos no material para imprimir e o tamanho máximo de cada um. */
export const MATERIAL_TIPOS = {
  'application/pdf': { extensao: 'pdf', maxBytes: 10 * 1024 * 1024 },
  'image/png': { extensao: 'png', maxBytes: 5 * 1024 * 1024 },
  'image/jpeg': { extensao: 'jpg', maxBytes: 5 * 1024 * 1024 },
  'image/webp': { extensao: 'webp', maxBytes: 5 * 1024 * 1024 },
} as const;
export type TipoMaterial = keyof typeof MATERIAL_TIPOS;

/** Um passo do roteiro, com o tempo estimado em minutos. */
export interface PassoRoteiro {
  id: string;
  titulo: string;
  minutos: number;
  /** Parágrafos separados por linha em branco; linhas com "- " viram lista. */
  descricao: string;
}

/** Arquivo para imprimir (PDF ou imagem); `arquivo` nulo = ainda não enviado. */
export interface MaterialPlano {
  id: string;
  nome: string;
  arquivo: string | null;
}

export interface PlanoAulaDocumento {
  schema: typeof PLANO_AULA_SCHEMA;
  objetivo: string;
  roteiro: PassoRoteiro[];
  atividade_offline: string;
  perguntas: string[];
  materiais: MaterialPlano[];
  /** Ids de `bncc_habilidade`. */
  bncc: number[];
}

/** Plano vazio de um módulo novo (o conteúdo pedagógico é escrito no console). */
export function planoVazio(): PlanoAulaDocumento {
  return {
    schema: PLANO_AULA_SCHEMA,
    objetivo: '',
    roteiro: [],
    atividade_offline: '',
    perguntas: [],
    materiais: [],
    bncc: [],
  };
}
