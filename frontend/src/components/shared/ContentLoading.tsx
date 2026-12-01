import '@/styles/content-loading.css';

type LoadingVariant = 'ranking' | 'trail';
const labels: Record<LoadingVariant, string> = {
  ranking: 'Carregando ranking',
  trail: 'Carregando roteiro de aulas',
};

/**
 * Silhuetas sem dados fictícios ou controles ativos durante a espera: o palco do ranking e a lista
 * de aulas ao lado da aula. Página do módulo, aula, álbum e cards do Início usam `GhostLoading`.
 */
export function ContentLoading({ variant }: { variant: LoadingVariant }) {
  return <div className={`content-loading content-loading--${variant}`} role="status" aria-label={labels[variant]} aria-busy="true">
    <div className="content-loading-visual" aria-hidden="true">
      {variant === 'ranking'
        ? <div className="content-loading-rank-stage"><i /><b /></div>
        : <div className="content-loading-rows">{[0, 1, 2].map(index => <div key={index}><i /><span /></div>)}</div>}
    </div>
  </div>;
}
