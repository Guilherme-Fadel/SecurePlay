import type { ReactNode } from 'react';
import '@/styles/ghost-loading.css';

/** `inert` (sem foco nem clique no fantasma); o tipo do React 18 ainda não conhece o atributo. */
const INERT = { inert: '' } as Record<string, string>;

interface GhostLoadingProps {
  /** Lido por leitores de tela enquanto carrega (ex.: "Carregando o ranking"); vazio quando outro aviso já anuncia. */
  label: string;
  /**
   * O próprio componente da tela, com dados de exemplo. Ele vira "fantasma": textos em barras,
   * imagens apagadas e nada clicável. Assim o carregamento tem exatamente o tamanho e o lugar do
   * conteúdo real, e a tela não pula quando os dados chegam.
   */
  children: ReactNode;
}

/**
 * Carregamento no formato do conteúdo (para cards e blocos de página). Os wrappers usam
 * `display: contents`, então o fantasma ocupa a mesma célula de grade do componente real.
 * Para áreas sem formato definido, use `LoadingIndicator` (três bolinhas).
 */
export function GhostLoading({ label, children }: GhostLoadingProps) {
  return (
    <div className="sp-ghost" aria-busy="true">
      {label && <span className="sp-ghost-label" role="status">{label}</span>}
      <div className="sp-ghost-body" aria-hidden="true" {...INERT}>{children}</div>
    </div>
  );
}
