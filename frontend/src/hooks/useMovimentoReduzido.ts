import { useReducedMotionConfig } from 'framer-motion';

/**
 * Movimento reduzido: o do aparelho (`prefers-reduced-motion`) ou a opção
 * "Menos animações" da conta, que chega pelo MotionConfig do AcessibilidadeProvider.
 * Use no lugar do `useReducedMotion` do framer-motion, que só enxerga o aparelho.
 */
export function useMovimentoReduzido(): boolean {
  return useReducedMotionConfig() === true;
}
