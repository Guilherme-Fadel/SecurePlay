import { useCallback, useEffect, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useMovimentoReduzido } from '@/hooks/useMovimentoReduzido';
import { proximoIndice } from './homeAvisosModel';

const ARRASTE_MINIMO = 40;

interface OpcoesDoCarrossel {
  total: number;
  /** Avança sozinho a cada `intervaloMs`; 0 desliga. */
  intervaloMs?: number;
  /** Pausa externa (ex.: uma janela aberta por cima). */
  pausado?: boolean;
}

/**
 * Estado de um carrossel: índice, avanço automático e arraste para os lados.
 * O avanço automático para com o mouse em cima, com o foco dentro, com a aba
 * escondida e com "Menos animações" (o aluno troca de slide pelas bolinhas ou arrastando).
 */
export function useCarrossel({ total, intervaloMs = 0, pausado = false }: OpcoesDoCarrossel) {
  const [indice, setIndice] = useState(0);
  const [emCima, setEmCima] = useState(false);
  const [focoDentro, setFocoDentro] = useState(false);
  const [abaVisivel, setAbaVisivel] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  const reduzido = useMovimentoReduzido();
  const inicioX = useRef<number | null>(null);
  const arrastou = useRef(false);

  const ir = useCallback((alvo: number) => setIndice(proximoIndice(alvo, 0, total)), [total]);
  const passo = useCallback((delta: number) => setIndice((atual) => proximoIndice(atual, delta, total)), [total]);

  useEffect(() => {
    if (indice >= total) setIndice(0);
  }, [indice, total]);

  useEffect(() => {
    const aoMudar = () => setAbaVisivel(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', aoMudar);
    return () => document.removeEventListener('visibilitychange', aoMudar);
  }, []);

  const rodando = intervaloMs > 0 && total > 1 && !pausado && !emCima && !focoDentro && abaVisivel && !reduzido;
  useEffect(() => {
    if (!rodando) return;
    const timer = window.setTimeout(() => passo(1), intervaloMs);
    return () => window.clearTimeout(timer);
  }, [rodando, intervaloMs, passo, indice]);

  const raiz = {
    onMouseEnter: () => setEmCima(true),
    onMouseLeave: () => setEmCima(false),
    onFocus: () => setFocoDentro(true),
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocoDentro(false);
    },
  };

  const trilho = {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      inicioX.current = event.clientX;
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      const inicio = inicioX.current;
      inicioX.current = null;
      if (inicio === null) return;
      const dx = event.clientX - inicio;
      arrastou.current = Math.abs(dx) >= ARRASTE_MINIMO;
      if (arrastou.current) passo(dx < 0 ? 1 : -1);
    },
    // Arrastar por cima de um botão troca o slide, sem apertar o botão.
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      if (!arrastou.current) return;
      arrastou.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    onPointerCancel: () => { inicioX.current = null; },
  };

  return { indice, ir, passo, raiz, trilho, rodando };
}
