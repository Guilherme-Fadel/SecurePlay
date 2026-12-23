import { useEffect, useState } from 'react';
import { useMovimentoReduzido } from '@/hooks/useMovimentoReduzido';

/**
 * Botão de voltar ao topo da landing. Aparece depois que o hero sai da tela
 * (uma altura de tela rolada) e, ao clicar, sobe a página e devolve o foco
 * para a marca do cabeçalho, para quem navega pelo teclado.
 */
export function LandingScrollTop() {
  const reduceMotion = useMovimentoReduzido();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      setVisible(window.scrollY > window.innerHeight);
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  const goTop = () => {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    document.querySelector<HTMLElement>('.lp-header-brand')?.focus({ preventScroll: true });
  };

  return (
    <button
      type="button"
      className={`lp-to-top${visible ? ' is-visible' : ''}`}
      onClick={goTop}
      aria-label="Voltar ao topo"
      title="Voltar ao topo"
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
    >
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
        <path d="M12 20V5M5 11.5 12 4.5l7 7" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
