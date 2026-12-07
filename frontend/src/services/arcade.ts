import { api } from '@/services/api';
import { invalidateProgress } from '@/lib/progressCache';
import type { NivelVisivel } from '@/lib/nivelJogo';

export interface ArcadeGameDto {
  slug: string;
  title: string;
  description: string;
  tag: string;
  xp: number;
  status: 'AVAILABLE' | 'SOON';
  color: string;
  colorDark: string;
  image: string | null;
  gameType: 'quiz' | 'phishing' | 'data_classify' | 'client_only' | 'palavra';
  /** Itens por rodada no nível do aluno; ausente em jogos client_only e na Palavra Secreta. */
  roundSize?: number;
  /** Segundos da rodada no nível do aluno (Quiz Relâmpago). */
  roundSeconds?: number;
  /** Nível do aluno neste jogo, decidido no servidor (J8). */
  nivel?: NivelVisivel;
}

export interface TokenState {
  balance: number;
  cap: number;
  nextRegenAt: number | null;
  nextRegenInSeconds: number;
}

export interface QuizQuestion {
  id: number;
  text: string;
  options: string[];
}

export interface StartRunResponse {
  runId: string;
  game: { slug: string; title: string; gameType: string };
  payload: { questions?: QuizQuestion[]; tempoSegundos?: number } & Record<string, unknown>;
  tokens: TokenState;
  /** Nível com que a partida foi sorteada no servidor. */
  nivel?: NivelVisivel;
}

export interface SubmitRunResponse {
  score: number;
  xpBase: number;
  multiplier: number;
  xpEarned: number;
  playsToday: number;
  feedback: unknown;
  tokens: TokenState;
  /** Nível do aluno depois da partida; `subiu` mostra a mensagem positiva. */
  nivel?: { nivel: number; anterior: number; subiu: boolean };
}

export interface QuizAnswer {
  questionId: number;
  selectedIndex: number;
}

export interface PhishingSampleView {
  id: number;
  kind: 'email' | 'site' | 'message';
  content: {
    sender?: string;
    subject?: string;
    body?: string;
    url?: string;
  };
}

export interface PhishingAnswer {
  sampleId: number;
  report?: boolean;
  signals?: string[];
}

export interface DataItemView {
  id: number;
  label: string;
}

export interface DataAnswer {
  itemId: number;
  level: string;
}

export type PalavraLetterState = 'correct' | 'present' | 'absent';

export interface PalavraGuessView {
  word: string;
  states: PalavraLetterState[];
}

/**
 * Partida do dia conferida no servidor; `hint` só vem depois de `hintAfterWrong`
 * tentativas erradas e `answer` só quando ela termina.
 */
export interface PalavraRunView {
  wordLength: number;
  maxAttempts: number;
  hintAfterWrong?: number;
  hint?: string;
  guesses: PalavraGuessView[];
  status: 'playing' | 'won' | 'lost';
  answer?: string;
}

export interface PalavraGuessResponse {
  payload: PalavraRunView;
  /** Recompensa ao terminar; nula durante a partida ou se a confirmação ficou pendente. */
  result: SubmitRunResponse | null;
}

export const getArcadeGames = () =>
  api.get<ArcadeGameDto[]>('/arcade/games').then((r) => r.data);

export const getTokens = () =>
  api.get<TokenState>('/arcade/tokens').then((r) => r.data);

export const startRun = (slug: string) =>
  api.post<StartRunResponse>(`/arcade/games/${slug}/start`).then((r) => r.data);

export const submitRun = async (
  runId: string,
  body: {
    quizAnswers?: QuizAnswer[];
    phishingAnswers?: PhishingAnswer[];
    dataAnswers?: DataAnswer[];
  },
) => {
  const { data } = await api.post<SubmitRunResponse>(`/arcade/runs/${runId}/submit`, body);
  invalidateProgress();
  return data;
};

/** Uma tentativa da Palavra Secreta; `attempt` é o índice (0 a 5) da linha enviada. */
export const guessPalavra = async (runId: string, guess: string, attempt: number) => {
  const { data } = await api.post<PalavraGuessResponse>(`/arcade/runs/${runId}/guess`, {
    guess,
    attempt,
  });
  if (data.payload.status !== 'playing') invalidateProgress();
  return data;
};
