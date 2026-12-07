import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { GameCorrection, GameHandler, GameRun } from './game-handler';
import {
  PALAVRA_ANSWERS,
  PALAVRA_HINT_AFTER_WRONG,
  PALAVRA_MAX_ATTEMPTS,
  PALAVRA_WORD_LENGTH,
  PalavraAnswer,
  PalavraEntry,
  isPalavraShape,
  isValidPalavraWord,
  normalizePalavraWord,
} from './palavra-words';
import { PALAVRA_FACEIS } from './palavra-answers';
import type { DificuldadePartida } from '../nivel/nivel-regras';

/**
 * Parâmetros da Palavra Secreta por nível (J8). O médio de 9 a 10 anos é o jogo de antes
 * (todas as palavras, dica após 3 erros). Fácil e 6 a 8 anos sorteiam só palavras do dia a
 * dia (`PALAVRA_FACEIS`) e mostram a dica antes; difícil usa as demais e a dica mais tarde.
 */
export interface ParametrosPalavra {
  dicaAposErros: number;
  palavras: 'faceis' | 'todas' | 'desafio';
}

export function parametrosPalavra(d: DificuldadePartida): ParametrosPalavra {
  if (d.faixa === '6-8')
    return { dicaAposErros: d.nivel === 1 ? 1 : 2, palavras: 'faceis' };
  if (d.nivel === 1) return { dicaAposErros: 2, palavras: 'faceis' };
  if (d.nivel === 3) return { dicaAposErros: 4, palavras: 'desafio' };
  return { dicaAposErros: PALAVRA_HINT_AFTER_WRONG, palavras: 'todas' };
}

export function palavrasDoNivel(
  grupo: ParametrosPalavra['palavras'],
): readonly PalavraEntry[] {
  if (grupo === 'todas') return PALAVRA_ANSWERS;
  const escolhidas = PALAVRA_ANSWERS.filter(
    ({ word }) => PALAVRA_FACEIS.has(word) === (grupo === 'faceis'),
  );
  return escolhidas.length ? escolhidas : PALAVRA_ANSWERS;
}

export type PalavraLetterState = 'correct' | 'present' | 'absent';
export type PalavraStatus = 'playing' | 'won' | 'lost';

export interface PalavraGuessView {
  word: string;
  states: PalavraLetterState[];
}

/**
 * O que o aluno vê. `hint` só aparece depois de `hintAfterWrong` tentativas erradas
 * (dica desde o início deixava a turma montar a tabela dica → palavra); `answer` só
 * quando a partida termina.
 */
export interface PalavraView {
  wordLength: number;
  maxAttempts: number;
  hintAfterWrong: number;
  hint?: string;
  guesses: PalavraGuessView[];
  status: PalavraStatus;
  answer?: string;
}

/** Gabarito guardado só no servidor (`arcade_run.answer_key`). */
interface PalavraAnswerKey {
  word: string;
  hint: string;
  guesses: string[];
  /** Erros antes da dica no nível da partida; ausente em partidas antigas (3). */
  hintAfterWrong?: number;
}

export interface PalavraPlay {
  answerKey: PalavraAnswerKey;
  view: PalavraView;
  /** A mesma tentativa já estava gravada (reenvio após falha de rede). */
  replay: boolean;
}

export const PALAVRA_INVALID_WORD_MESSAGE =
  'Palavra não encontrada em português ou inglês.';
const MIN_WIN_SCORE = 50;
const SCORE_STEP = 10;

/** Cores de uma tentativa, contando letras repetidas como no jogo original. */
export function evaluatePalavraGuess(
  guess: string,
  answer: string,
): PalavraLetterState[] {
  const result: PalavraLetterState[] = new Array<PalavraLetterState>(
    guess.length,
  ).fill('absent');
  const counts = new Map<string, number>();
  for (const ch of answer) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  for (let i = 0; i < guess.length; i++) {
    if (guess[i] === answer[i]) {
      result[i] = 'correct';
      counts.set(guess[i], (counts.get(guess[i]) ?? 0) - 1);
    }
  }
  for (let i = 0; i < guess.length; i++) {
    if (result[i] === 'correct') continue;
    const left = counts.get(guess[i]) ?? 0;
    if (left > 0) {
      result[i] = 'present';
      counts.set(guess[i], left - 1);
    }
  }
  return result;
}

/** Vitória na 1ª tentativa vale 100; cada tentativa a mais tira 10, até 50. Derrota vale 0. */
export function palavraScore(status: PalavraStatus, attempts: number): number {
  if (status !== 'won') return 0;
  return Math.max(MIN_WIN_SCORE, 100 - (attempts - 1) * SCORE_STEP);
}

function statusOf(key: PalavraAnswerKey): PalavraStatus {
  if (key.guesses.at(-1) === key.word) return 'won';
  return key.guesses.length >= PALAVRA_MAX_ATTEMPTS ? 'lost' : 'playing';
}

function parseKey(answerKey: unknown): PalavraAnswerKey {
  const key = answerKey as Partial<PalavraAnswerKey> | null;
  if (
    !key ||
    typeof key.word !== 'string' ||
    !isPalavraShape(key.word) ||
    typeof key.hint !== 'string' ||
    !Array.isArray(key.guesses) ||
    key.guesses.length > PALAVRA_MAX_ATTEMPTS ||
    !key.guesses.every((g) => typeof g === 'string' && isPalavraShape(g)) ||
    (key.hintAfterWrong !== undefined &&
      (!Number.isInteger(key.hintAfterWrong) ||
        key.hintAfterWrong < 0 ||
        key.hintAfterWrong > PALAVRA_MAX_ATTEMPTS))
  )
    throw new BadRequestException('Partida inválida.');
  return {
    word: key.word,
    hint: key.hint,
    guesses: [...key.guesses],
    ...(key.hintAfterWrong !== undefined
      ? { hintAfterWrong: key.hintAfterWrong }
      : {}),
  };
}

function viewOf(key: PalavraAnswerKey): PalavraView {
  const status = statusOf(key);
  const wrong = key.guesses.filter((guess) => guess !== key.word).length;
  const hintAfterWrong = key.hintAfterWrong ?? PALAVRA_HINT_AFTER_WRONG;
  return {
    wordLength: PALAVRA_WORD_LENGTH,
    maxAttempts: PALAVRA_MAX_ATTEMPTS,
    hintAfterWrong,
    ...(wrong >= hintAfterWrong ? { hint: key.hint } : {}),
    guesses: key.guesses.map((word) => ({
      word,
      states: evaluatePalavraGuess(word, key.word),
    })),
    status,
    ...(status === 'playing' ? {} : { answer: key.word }),
  };
}

@Injectable()
export class PalavraHandler implements GameHandler {
  /** Sorteia a palavra e uma das dicas dela, para a mesma palavra não ter dica fixa. */
  protected pickAnswer(
    pool: readonly PalavraEntry[] = PALAVRA_ANSWERS,
  ): PalavraAnswer {
    const { word, hints } = pool[randomInt(pool.length)];
    return { word, hint: hints[randomInt(hints.length)] };
  }

  /** Sem `dificuldade` (testes e chamadas antigas): o jogo de antes do J8. */
  buildRun(
    _usuarioId?: number,
    dificuldade?: DificuldadePartida,
  ): Promise<GameRun> {
    const params = dificuldade ? parametrosPalavra(dificuldade) : undefined;
    const { word, hint } = this.pickAnswer(
      params ? palavrasDoNivel(params.palavras) : PALAVRA_ANSWERS,
    );
    const answerKey: PalavraAnswerKey = {
      word,
      hint,
      guesses: [],
      ...(params ? { hintAfterWrong: params.dicaAposErros } : {}),
    };
    return Promise.resolve({ payload: viewOf(answerKey), answerKey });
  }

  /**
   * Confere uma tentativa contra o gabarito do servidor. `attempt` é o índice (0..5) que o
   * aluno acha que está jogando: reenvio idêntico devolve o estado sem gastar tentativa;
   * fora de ordem pede para atualizar a partida.
   */
  play(answerKey: unknown, rawGuess: string, attempt: number): PalavraPlay {
    const key = parseKey(answerKey);
    const guess = normalizePalavraWord(rawGuess);
    if (!Number.isInteger(attempt) || attempt < 0)
      throw new BadRequestException('Tentativa inválida.');
    if (attempt < key.guesses.length && key.guesses[attempt] === guess)
      return { answerKey: key, view: viewOf(key), replay: true };
    if (statusOf(key) !== 'playing')
      throw new BadRequestException('Partida encerrada.');
    if (attempt !== key.guesses.length)
      throw new ConflictException(
        'Tentativa fora de ordem. Atualize a partida.',
      );
    if (!isPalavraShape(guess))
      throw new BadRequestException(
        `A palavra precisa ter ${PALAVRA_WORD_LENGTH} letras.`,
      );
    if (!isValidPalavraWord(guess))
      throw new UnprocessableEntityException(PALAVRA_INVALID_WORD_MESSAGE);
    key.guesses.push(guess);
    return { answerKey: key, view: viewOf(key), replay: false };
  }

  /**
   * Reenvio de uma tentativa depois que a partida terminou (o gabarito já pode ter sido
   * apagado): só confirma o que está no enunciado final, nunca aceita tentativa nova.
   */
  replayFinished(
    payload: unknown,
    rawGuess: string,
    attempt: number,
  ): PalavraView {
    const view = payload as PalavraView | null;
    const guess = normalizePalavraWord(rawGuess);
    if (
      view &&
      view.status !== 'playing' &&
      Array.isArray(view.guesses) &&
      view.guesses[attempt]?.word === guess
    )
      return view;
    throw new BadRequestException('Partida encerrada.');
  }

  /** O resultado vem só das tentativas gravadas no servidor; o corpo do envio é ignorado. */
  correct(answerKey: unknown): GameCorrection {
    const key = parseKey(answerKey);
    const view = viewOf(key);
    if (view.status === 'playing')
      throw new BadRequestException('Partida ainda em andamento.');
    const attempts = key.guesses.length;
    return {
      score: palavraScore(view.status, attempts),
      feedback: {
        won: view.status === 'won',
        attempts,
        maxAttempts: PALAVRA_MAX_ATTEMPTS,
        answer: key.word,
        guesses: view.guesses,
      },
    };
  }
}
