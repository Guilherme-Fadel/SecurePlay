import type { PalavraGuessView, PalavraLetterState, PalavraRunView } from '@/services/arcade';

export type LetterState = PalavraLetterState;

export function mergeKeyStates(current: Record<string, LetterState>, guess: string, states: LetterState[]): Record<string, LetterState> {
    const rank: Record<LetterState, number> = { absent: 0, present: 1, correct: 2 };
    const next = { ...current };
    const g = guess.toUpperCase();
    for (let i = 0; i < g.length; i++) {
        const ch = g[i];
        const s = states[i];
        if (next[ch] == null || rank[s] > rank[next[ch]]) {
            next[ch] = s;
        }
    }
    return next;
}

/** Cores do teclado a partir das tentativas já conferidas pelo servidor. */
export function keyStatesFor(guesses: PalavraGuessView[]): Record<string, LetterState> {
    return guesses.reduce<Record<string, LetterState>>((map, guess) => mergeKeyStates(map, guess.word, guess.states), {});
}

/** Abertura só sem tentativas; com tentativas volta ao jogo; terminada vai ao resultado. */
export function phaseForRun(run: Pick<PalavraRunView, 'status' | 'guesses'>): 'opening' | 'playing' | 'result' {
    if (run.status !== 'playing')
        return 'result';
    return run.guesses.length > 0 ? 'playing' : 'opening';
}

/**
 * Texto do quadro de dica. O servidor só manda a dica depois de algumas tentativas
 * erradas; antes disso o quadro diz quantas faltam.
 */
export function hintTextFor(run: Pick<PalavraRunView, 'hint' | 'hintAfterWrong' | 'guesses'> | null): string {
    if (run?.hint)
        return run.hint;
    const after = run?.hintAfterWrong ?? 3;
    const wrong = run?.guesses.filter((guess) => !guess.states.every((state) => state === 'correct')).length ?? 0;
    const left = Math.max(1, after - wrong);
    return `A dica aparece depois de ${after} tentativas erradas. ${left === 1 ? 'Falta 1' : `Faltam ${left}`}.`;
}

export type GuessErrorKind = 'invalid' | 'resync' | 'network';

/**
 * Como tratar a falha de uma tentativa:
 * - `invalid` (422): palavra recusada pelo servidor, não gastou tentativa;
 * - `resync` (400/409): a partida mudou (outra aba, encerrada, expirada); recarregar;
 * - `network`: sem resposta, 5xx ou limite; a mesma tentativa pode ser reenviada.
 */
export function classifyGuessError(error: unknown): { kind: GuessErrorKind; message: string | null } {
    const response = (error as { response?: { status?: number; data?: { message?: unknown } } } | null)?.response;
    const raw = response?.data?.message;
    const message = Array.isArray(raw) ? raw.join(' ') : typeof raw === 'string' ? raw : null;
    if (response?.status === 422)
        return { kind: 'invalid', message };
    if (response?.status === 400 || response?.status === 409)
        return { kind: 'resync', message };
    return { kind: 'network', message: null };
}
