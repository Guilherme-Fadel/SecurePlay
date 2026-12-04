import { useRef } from 'react';
import { urlSegura } from '@/lib/aulaDocumento/urlSegura';
import type { BlocoAulaPublico } from '@/lib/aulaDocumento/contrato';

type BlocoVideo = Extract<BlocoAulaPublico, { tipo: 'video' }>;

/** Parte do vídeo realmente reproduzida (soma dos trechos tocados), de 0 a 1. */
export function fracaoAssistida(video: Pick<HTMLVideoElement, 'duration' | 'played'>): number {
  if (!Number.isFinite(video.duration) || video.duration <= 0) return 0;
  let total = 0;
  for (let i = 0; i < video.played.length; i++) total += video.played.end(i) - video.played.start(i);
  return Math.min(1, total / video.duration);
}

export const FRACAO_VIDEO_OBRIGATORIO = 0.9;

/** Vídeo dentro de uma etapa. Avisa quando 90% foram tocados (pular não conta). */
export function BlocoVideoAula({ bloco, onAssistido }: { bloco: BlocoVideo; onAssistido: (id: string) => void }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const url = urlSegura(bloco.url);
  const medir = () => {
    if (ref.current && fracaoAssistida(ref.current) >= FRACAO_VIDEO_OBRIGATORIO) onAssistido(bloco.id);
  };
  return (
    <figure className="lesson-figure lesson-figure--video">
      {url ? (
        <video
          ref={ref}
          className="lesson-figure-video"
          src={url}
          controls
          controlsList="nodownload"
          preload="metadata"
          playsInline
          onTimeUpdate={medir}
          onEnded={medir}
        />
      ) : (
        <div className="lesson-player-empty" role="status">Vídeo indisponível no momento.</div>
      )}
      {bloco.legenda && <figcaption>{bloco.legenda}</figcaption>}
    </figure>
  );
}
