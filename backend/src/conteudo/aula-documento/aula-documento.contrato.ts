/**
 * Contrato do documento de aula (aulas em etapas e blocos).
 *
 * Fonte da verdade do formato. `frontend/src/lib/aulaDocumento/contrato.ts` é uma
 * cópia byte a byte deste arquivo: altere aqui e copie para lá. O teste
 * `frontend/scripts/test-aula-documento.cjs` falha se as duas cópias divergirem.
 *
 * Regras de segurança do formato (ver docs/architecture/0004-aulas-em-blocos.md):
 * - Todo texto é texto puro. Nada é HTML; o player renderiza como nós de texto do React.
 * - Mídia nunca é URL: só chaves do S3 da própria aula, resolvidas no servidor.
 * - Campos desconhecidos são recusados; o documento salvo é reconstruído campo a campo.
 * - A resposta certa e a explicação do quiz nunca vão para o aluno antes da correção.
 */

export const AULA_DOCUMENTO_SCHEMA = 1 as const;

export const AULA_DOCUMENTO_LIMITES = {
  /**
   * Tamanho máximo do JSON, em bytes (UTF-8). Fica abaixo do limite padrão de
   * 100 KB do corpo JSON da API, então nenhuma rota precisa afrouxar esse limite.
   */
  documentoBytes: 96 * 1024,
  etapas: 12,
  blocosPorEtapa: 30,
  quizPerguntas: 20,
  alternativasMin: 2,
  alternativasMax: 5,
  paginasQuadrinho: 40,
  id: 32,
  rotuloEtapa: 24,
  tituloEtapa: 80,
  texto: 4000,
  frase: 300,
  textoAlternativo: 300,
  legenda: 200,
  fala: 280,
  pergunta: 300,
  alternativa: 200,
  explicacao: 500,
  videoDuracaoMaxS: 3600,
} as const;

export const PAPEIS_ETAPA = [
  'entenda',
  'situacao',
  'como_agir',
  'reflita',
  'livre',
] as const;
export type PapelEtapa = (typeof PAPEIS_ETAPA)[number];

export const TIPOS_BLOCO = [
  'texto',
  'objetivo',
  'alerta',
  'pergunta',
  'imagem',
  'quadrinho',
  'video',
  'personagem',
] as const;
export type TipoBloco = (typeof TIPOS_BLOCO)[number];

/** Expressões do BrandCharacter aceitas no bloco de personagem. */
export const EXPRESSOES_PERSONAGEM = [
  'open',
  'happy',
  'wink',
  'surprised',
  'curious',
  'startled',
  'playful',
] as const;
export type ExpressaoPersonagem = (typeof EXPRESSOES_PERSONAGEM)[number];

/** Chave S3 de um arquivo da aula; `null` = ainda não enviado (só em rascunho). */
export type ChaveArquivo = string | null;

/**
 * `texto` aceita uma marcação mínima, interpretada só no player:
 * parágrafos separados por linha em branco, linhas começando com "- " viram lista,
 * `**negrito**` e `*itálico*`. Nunca é HTML.
 */
export interface BlocoTexto {
  id: string;
  tipo: 'texto';
  texto: string;
}
/** Uma frase de destaque, sem marcação. */
export interface BlocoFrase {
  id: string;
  tipo: 'objetivo' | 'alerta' | 'pergunta';
  texto: string;
}
export interface BlocoImagem {
  id: string;
  tipo: 'imagem';
  arquivo: ChaveArquivo;
  alt: string;
  legenda: string;
}
export interface PaginaQuadrinho {
  arquivo: ChaveArquivo;
  alt: string;
}
export interface BlocoQuadrinho {
  id: string;
  tipo: 'quadrinho';
  paginas: PaginaQuadrinho[];
}
export interface BlocoVideo {
  id: string;
  tipo: 'video';
  arquivo: ChaveArquivo;
  /** Duração em segundos; usada na regra que impede pular o vídeo. */
  duracao_s: number;
  /** Obrigatório: a próxima etapa só libera com 90% assistidos. */
  obrigatorio: boolean;
  legenda: string;
}
export interface BlocoPersonagem {
  id: string;
  tipo: 'personagem';
  expressao: ExpressaoPersonagem;
  fala: string;
}

export type BlocoAula =
  | BlocoTexto
  | BlocoFrase
  | BlocoImagem
  | BlocoQuadrinho
  | BlocoVideo
  | BlocoPersonagem;

export interface EtapaAula {
  id: string;
  papel: PapelEtapa;
  /** Rótulo curto da trilha ("Entenda"). */
  rotulo: string;
  /** Título exibido na etapa ("Entenda o tema"). */
  titulo: string;
  blocos: BlocoAula[];
}

export interface PerguntaQuiz {
  id: string;
  pergunta: string;
  alternativas: string[];
  /** Índice da alternativa correta. Nunca sai para o aluno antes da correção. */
  correta: number;
  explicacao: string;
}

export interface AulaDocumento {
  schema: typeof AULA_DOCUMENTO_SCHEMA;
  etapas: EtapaAula[];
  quiz: PerguntaQuiz[];
}

/* ---------- Visão do aluno (o que a API de aluno devolve) ---------- */

/** Arquivo resolvido no servidor para uma URL assinada e temporária. */
export type UrlArquivo = string | null;

export type BlocoAulaPublico =
  | BlocoTexto
  | BlocoFrase
  | (Omit<BlocoImagem, 'arquivo'> & { url: UrlArquivo })
  | {
      id: string;
      tipo: 'quadrinho';
      paginas: { url: UrlArquivo; alt: string }[];
    }
  | (Omit<BlocoVideo, 'arquivo'> & { url: UrlArquivo })
  | BlocoPersonagem;

export interface EtapaAulaPublica extends Omit<EtapaAula, 'blocos'> {
  blocos: BlocoAulaPublico[];
}

/** Sem quiz: as perguntas continuam vindo de `aula_quiz`, sem a resposta certa. */
export interface AulaDocumentoPublico {
  schema: typeof AULA_DOCUMENTO_SCHEMA;
  etapas: EtapaAulaPublica[];
}
