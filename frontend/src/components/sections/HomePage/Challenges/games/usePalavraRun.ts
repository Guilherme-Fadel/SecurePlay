import { useCallback, useEffect, useRef, useState } from 'react';
import { guessPalavra, startRun, type PalavraRunView, type SubmitRunResponse } from '@/services/arcade';
import { ehNivelJogo, type NivelJogo } from '@/lib/nivelJogo';
import { classifyGuessError, phaseForRun, type GuessErrorKind } from './palavraLogic';

export type PalavraPhase = 'loading' | 'error' | 'opening' | 'playing' | 'result';

export type PalavraGuessOutcome = {
    ok: true;
    /** O servidor gravou uma linha nova (falso quando só confirmou um reenvio). */
    added: boolean;
    run: PalavraRunView;
} | {
    ok: false;
    kind: GuessErrorKind;
    message: string | null;
};

const SLUG = 'termotech';
const START_ERROR = 'Não foi possível abrir a palavra do dia. Tente novamente.';

/**
 * Partida do dia da Palavra Secreta, mantida pelo servidor: o start devolve a palavra
 * sorteada (sem a resposta), as tentativas já feitas e, se acabou, a resposta; cada
 * tentativa é conferida em `/arcade/runs/:runId/guess`.
 */
export function usePalavraRun() {
    const [runId, setRunId] = useState<string | null>(null);
    const [run, setRun] = useState<PalavraRunView | null>(null);
    const [phase, setPhase] = useState<PalavraPhase>('loading');
    const [errorMsg, setErrorMsg] = useState('');
    // Nível da partida do dia (vem do start) e recompensa ao terminar (traz a subida de nível).
    const [nivel, setNivel] = useState<NivelJogo | null>(null);
    const [resultado, setResultado] = useState<SubmitRunResponse | null>(null);
    const aliveRef = useRef(true);
    const fetchRun = useCallback(async () => {
        const res = await startRun(SLUG);
        const view = res.payload as unknown as PalavraRunView;
        if (aliveRef.current) {
            setRunId(res.runId);
            setRun(view);
            if (res.nivel && ehNivelJogo(res.nivel.nivel))
                setNivel(res.nivel.nivel);
        }
        return view;
    }, []);
    const loadRun = useCallback(() => {
        setPhase('loading');
        fetchRun()
            .then((view) => {
            if (aliveRef.current)
                setPhase(phaseForRun(view));
        })
            .catch((err) => {
            if (!aliveRef.current)
                return;
            const msg = err?.response?.data?.message ?? START_ERROR;
            setErrorMsg(Array.isArray(msg) ? msg.join(' ') : String(msg));
            setPhase('error');
        });
    }, [fetchRun]);
    useEffect(() => {
        aliveRef.current = true;
        loadRun();
        return () => {
            aliveRef.current = false;
        };
    }, [loadRun]);
    const send = useCallback(async (candidate: string): Promise<PalavraGuessOutcome> => {
        if (!runId || !run)
            return { ok: false, kind: 'network', message: null };
        const attempt = run.guesses.length;
        try {
            const { payload, result } = await guessPalavra(runId, candidate, attempt);
            if (aliveRef.current) {
                setRun(payload);
                if (result)
                    setResultado(result);
            }
            return { ok: true, added: payload.guesses.length > attempt, run: payload };
        }
        catch (err) {
            const failure = classifyGuessError(err);
            // A partida mudou no servidor (outra aba, encerrada): mostra o estado de lá.
            if (failure.kind === 'resync')
                await fetchRun().catch(() => undefined);
            return { ok: false, ...failure };
        }
    }, [runId, run, fetchRun]);
    return { run, phase, setPhase, errorMsg, loadRun, send, alive: aliveRef, nivel, resultado };
}
