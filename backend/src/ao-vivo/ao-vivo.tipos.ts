import type { TempoPergunta } from './ao-vivo-regras';

export type FonteTipo = 'aula' | 'banco';
export type FaseSala =
  | 'lobby'
  | 'pergunta'
  | 'resultado'
  | 'placar'
  | 'encerrada';

/** Pergunta com a resposta certa: só existe no servidor (Redis) até a pergunta fechar. */
export interface PerguntaSala {
  texto: string;
  alternativas: string[];
  correta: number;
}

/** Resultado de uma pergunta já fechada (pode ir para os clientes). */
export interface PerguntaFechada {
  correta: number;
  distribuicao: number[];
  respostas: number;
  acertos: number;
}

export interface PontuacaoAluno {
  pontos: number;
  acertos: number;
  respondidas: number;
  /** Pontos da última pergunta fechada (feedback do aluno). */
  ultima: { alternativa: number | null; pontos: number } | null;
}

/** Estado da sala guardado no Redis (JSON, TTL de 2 h). */
export interface SalaEstado {
  id: string;
  codigo: string;
  turmaId: number;
  empresaId: number;
  criadoPor: number;
  fonte: { tipo: FonteTipo; id: number; titulo: string };
  tempoSegundos: TempoPergunta;
  perguntas: PerguntaSala[];
  fase: FaseSala;
  /** -1 no lobby; depois, a pergunta atual (aberta ou já fechada). */
  indice: number;
  abertaEm: number | null;
  fechaEm: number | null;
  /** Professor desconectado: a sala congela e o tempo restante fica guardado. */
  pausada: boolean;
  restanteMs: number | null;
  fechadas: PerguntaFechada[];
  placar: Record<string, PontuacaoAluno>;
  criadaEm: number;
  iniciadaEm: number | null;
  expiraEm: number;
  /** Id da sala gravada no MySQL ao encerrar (null se nada foi gravado). */
  registroId: number | null;
}
