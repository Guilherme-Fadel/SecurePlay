import type { CSSProperties, ReactNode } from 'react';
import { framedBounds } from '@/components/shared/Character/artBounds';
import { ARTBOARD } from '@/components/shared/Character/characterLook';
import { useArtBounds } from '@/components/shared/Character/useArtBounds';

/**
 * Miniatura só do acessório enviado: recorta a arte da prancheta do personagem pela
 * caixa dos pixels visíveis. Enquanto mede, o espaço fica reservado e vazio (sem imagem inteira que
 * depois pula para o recorte); se não der para medir, `fallback` volta ao personagem vestindo a peça.
 * A `<img>` é comum, sem CORS: só a medição (useArtBounds) precisa que o bucket libere CORS.
 */
export function PieceArtThumb({ artUrl, fallback }: { artUrl: string; fallback: ReactNode }) {
  const state = useArtBounds(artUrl);
  if (state.status === 'failed') return <>{fallback}</>;
  if (state.status === 'loading') {
    return <span className="chr-thumb chr-thumb--art is-loading" aria-hidden="true" />;
  }
  const { x, y, w, h } = framedBounds(state.bounds);
  const style: CSSProperties & Record<'--art-ratio', number> = { '--art-ratio': (w * ARTBOARD.width) / (h * ARTBOARD.height) };
  const imageStyle: CSSProperties = { width: `${100 / w}%`, left: `${(-x / w) * 100}%`, top: `${(-y / h) * 100}%` };
  return (
    <span className="chr-thumb chr-thumb--art" aria-hidden="true">
      <span className="chr-art-crop" style={style}><img src={artUrl} alt="" decoding="async" style={imageStyle} /></span>
    </span>
  );
}
