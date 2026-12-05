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
  isPalavraShape,
  isValidPalavraWord,
  normalizePalavraWord,
} from './palavra-words';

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
    !key.guesses.every((g) => typeof g === 'string' && isPalavraShape(g))
  )
    throw new BadRequestException('Partida inválida.');
  return { word: key.word, hint: key.hint, guesses: [...key.guesses] };
}

function viewOf(key: PalavraAnswerKey): PalavraView {
  const status = statusOf(key);
  const wrong = key.guesses.filter((guess) => guess !== key.word).length;
  return {
    wordLength: PALAVRA_WORD_LENGTH,
    maxAttempts: PALAVRA_MAX_ATTEMPTS,
    hintAfterWrong: PALAVRA_HINT_AFTER_WRONG,
    ...(wrong >= PALAVRA_HINT_AFTER_WRONG ? { hint: key.hint } : {}),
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
  protected pickAnswer(): PalavraAnswer {
    const { word, hints } = PALAVRA_ANSWERS[randomInt(PALAVRA_ANSWERS.length)];
    return { word, hint: hints[randomInt(hints.length)] };
  }

  buildRun(): Promise<GameRun> {
    const { word, hint } = this.pickAnswer();
    const answerKey: PalavraAnswerKey = { word, hint, guesses: [] };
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
