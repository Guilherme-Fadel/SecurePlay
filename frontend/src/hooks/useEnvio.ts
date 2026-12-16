import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';

/**
 * Uma ação por vez: enquanto a anterior não termina, novas chamadas são ignoradas.
 * A trava usa ref (vale já no segundo clique do mesmo instante) e o estado
 * `enviando` serve para desabilitar o botão. Libera ao terminar, com sucesso ou erro.
 */
export function useEnvio() {
  const emAndamento = useRef(false);
  const montado = useRef(true);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  const enviar = useCallback(async <T,>(acao: () => Promise<T>): Promise<T | undefined> => {
    if (emAndamento.current) return undefined;
    emAndamento.current = true;
    setEnviando(true);
    try {
      return await acao();
    } finally {
      emAndamento.current = false;
      if (montado.current) setEnviando(false);
    }
  }, []);

  return { enviando, enviar };
}

export type CliqueTalvezAssincrono = (event: MouseEvent<HTMLButtonElement>) => unknown;

/**
 * Para botões: se o `onClick` devolver uma Promise, o botão fica desabilitado
 * (e `aria-busy`) até ela terminar, e cliques repetidos nesse meio são ignorados.
 */
export function useCliqueUnico(onClick?: CliqueTalvezAssincrono) {
  const { enviando, enviar } = useEnvio();
  const emAndamento = useRef(false);

  const handleClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      if (!onClick) return;
      if (emAndamento.current) {
        event.preventDefault();
        return;
      }
      const retorno = onClick(event);
      if (retorno && typeof (retorno as Promise<unknown>).then === 'function') {
        emAndamento.current = true;
        void enviar(() => Promise.resolve(retorno as Promise<unknown>))
          .catch(() => undefined)
          .finally(() => {
            emAndamento.current = false;
          });
      }
    },
    [onClick, enviar],
  );

  return { pendente: enviando, handleClick: onClick ? handleClick : undefined };
}
