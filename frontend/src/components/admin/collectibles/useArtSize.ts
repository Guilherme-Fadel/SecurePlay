import { useEffect, useState } from 'react';

export interface ArtSize { width: number; height: number }

/** Tamanho natural de uma arte já publicada. `<img>` comum, sem CORS: só lê as dimensões. */
export function useArtSize(url: string | null | undefined): ArtSize | null {
  const [size, setSize] = useState<{ url: string; value: ArtSize } | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    let active = true;
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      if (active && image.naturalWidth > 0 && image.naturalHeight > 0) {
        setSize({ url, value: { width: image.naturalWidth, height: image.naturalHeight } });
      }
    };
    image.src = url;
    return () => { active = false; };
  }, [url]);
  return url && size?.url === url ? size.value : null;
}
