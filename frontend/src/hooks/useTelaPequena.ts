import { useSyncExternalStore } from 'react';

/** Celular: até 720 px, o mesmo corte das listas do console (cartões no lugar da tabela). */
export const LARGURA_TELA_PEQUENA = 720;

const consulta = (largura: number) => `(max-width: ${largura}px)`;

/** Verdadeiro em telas estreitas, acompanhando giro do aparelho, redimensionamento e zoom. */
export function useTelaPequena(largura = LARGURA_TELA_PEQUENA) {
  return useSyncExternalStore(
    (avisar) => {
      const media = window.matchMedia(consulta(largura));
      media.addEventListener('change', avisar);
      return () => media.removeEventListener('change', avisar);
    },
    () => window.matchMedia(consulta(largura)).matches,
    () => false,
  );
}
