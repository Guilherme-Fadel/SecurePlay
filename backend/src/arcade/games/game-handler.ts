import { SubmitRunDto } from '../dto/arcade.dto';
import type { DificuldadePartida } from '../nivel/nivel-regras';
export interface GameRun {
  payload: unknown;
  answerKey: unknown;
}
export interface GameCorrection {
  score: number;
  /** Acerto da partida (0 a 100) para o nível adaptativo; ausente = `score`. */
  acerto?: number;
  feedback: unknown;
}
export interface GameHandler {
  /** Quantidade de itens de uma rodada no nível médio de 9 a 10 anos (padrão). */
  readonly roundSize?: number;
  /** Quantidade de itens no nível do aluno; exposta no catálogo dos jogos. */
  roundSizeFor?(dificuldade: DificuldadePartida): number;
  /** Tempo da rodada em segundos no nível do aluno (jogos com relógio). */
  roundSecondsFor?(dificuldade: DificuldadePartida): number;
  /**
   * Sorteia a rodada no nível decidido pelo servidor (J8); o aluno define o conjunto
   * permitido em jogos que dependem do estudo.
   */
  buildRun(
    usuarioId: number,
    dificuldade?: DificuldadePartida,
  ): Promise<GameRun>;
  correct(answerKey: unknown, dto: SubmitRunDto): GameCorrection;
}
