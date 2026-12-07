import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PREFERENCIAS_PADRAO,
  aplicarNoRoot,
  gravarPreferenciasLocais,
  lerPreferenciasLocais,
  normalizarPreferencias,
  type PreferenciasAcessibilidade,
} from '@/lib/acessibilidade';
import { obterAcessibilidade, salvarAcessibilidade } from '@/services/acessibilidade';

type StatusSessao = 'idle' | 'loading' | 'authenticated' | 'unavailable' | 'unauthenticated';

function armazenamento(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Estado das preferências de acessibilidade: começa no espelho local (o mesmo que
 * o script do index.html aplicou antes da pintura), troca pelo do servidor quando
 * a sessão carrega e grava cada mudança no servidor em fila (a última vence).
 * Sair da conta volta ao padrão, para o próximo aluno do mesmo computador.
 */
export function useAcessibilidadePreferencias({ status, userId }: { status: StatusSessao; userId: number | null }) {
  const [prefs, setPrefs] = useState<PreferenciasAcessibilidade>(() => lerPreferenciasLocais(armazenamento()));
  const prefsRef = useRef(prefs);
  const statusRef = useRef(status);
  const statusAnterior = useRef(status);
  /** Sobe a cada mudança local: a resposta do servidor que chega depois não a desfaz. */
  const versaoRef = useRef(0);
  const filaRef = useRef<Promise<unknown>>(Promise.resolve());
  statusRef.current = status;

  const aplicar = useCallback((proximas: PreferenciasAcessibilidade) => {
    prefsRef.current = proximas;
    setPrefs(proximas);
    gravarPreferenciasLocais(armazenamento(), proximas);
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') aplicarNoRoot(document.documentElement, prefs);
  }, [prefs]);

  useEffect(() => {
    if (status !== 'authenticated' || !userId) return;
    let cancelado = false;
    const versao = versaoRef.current;
    obterAcessibilidade()
      .then((doServidor) => {
        if (!cancelado && versao === versaoRef.current) aplicar(doServidor);
      })
      .catch(() => {
        // Sem resposta: segue o espelho local até a próxima sessão.
      });
    return () => { cancelado = true; };
  }, [status, userId, aplicar]);

  useEffect(() => {
    const anterior = statusAnterior.current;
    statusAnterior.current = status;
    if (anterior === 'authenticated' && status === 'unauthenticated') {
      versaoRef.current += 1;
      aplicar({ ...PREFERENCIAS_PADRAO });
    }
  }, [status, aplicar]);

  /** Aplica na hora e grava na conta; devolve false se o servidor não confirmou. */
  const atualizar = useCallback((parcial: Partial<PreferenciasAcessibilidade>): Promise<boolean> => {
    versaoRef.current += 1;
    aplicar(normalizarPreferencias({ ...prefsRef.current, ...parcial }));
    if (statusRef.current !== 'authenticated') return Promise.resolve(true);
    const envio = filaRef.current.then(() => salvarAcessibilidade(prefsRef.current)).then(() => true, () => false);
    filaRef.current = envio;
    return envio;
  }, [aplicar]);

  return { prefs, atualizar };
}
