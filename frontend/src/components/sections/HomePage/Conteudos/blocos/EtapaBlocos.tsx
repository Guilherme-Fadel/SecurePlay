import type { Ref } from 'react';
import { BrandCharacter } from '@/components/shared/BrandCharacter';
import { TextoRico } from '@/components/shared/TextoRico';
import { urlSegura } from '@/lib/aulaDocumento/urlSegura';
import type { BlocoAulaPublico, EtapaAulaPublica } from '@/lib/aulaDocumento/contrato';
import { BlocoVideoAula } from './BlocoVideoAula';

function Imagem({ url, alt }: { url: string | null; alt: string }) {
  const segura = urlSegura(url);
  return segura
    ? <img src={segura} alt={alt} loading="lazy" decoding="async" />
    : <div className="lesson-comic-empty" role="status">Imagem indisponível no momento.</div>;
}

function Bloco({ bloco, onVideoAssistido }: { bloco: BlocoAulaPublico; onVideoAssistido: (id: string) => void }) {
  switch (bloco.tipo) {
    case 'texto':
      return <TextoRico texto={bloco.texto} className="lesson-rich" />;
    case 'objetivo':
      return <div className="lesson-goal"><div><small>Objetivo da aula</small><span>{bloco.texto}</span></div></div>;
    case 'alerta':
      return <div className="lesson-alert" role="note"><div><strong>Sinal de alerta</strong><span>{bloco.texto}</span></div></div>;
    case 'pergunta':
      return <div className="lesson-reflect"><small>Para refletir</small><p>{bloco.texto}</p></div>;
    case 'imagem':
      return (
        <figure className="lesson-figure">
          <Imagem url={bloco.url} alt={bloco.alt} />
          {bloco.legenda && <figcaption>{bloco.legenda}</figcaption>}
        </figure>
      );
    case 'quadrinho':
      return (
        <div className="lesson-comic lesson-comic-stack">
          {bloco.paginas.map((pagina, i) => <Imagem key={i} url={pagina.url} alt={pagina.alt} />)}
        </div>
      );
    case 'video':
      return <BlocoVideoAula bloco={bloco} onAssistido={onVideoAssistido} />;
    case 'personagem':
      return (
        <div className="lesson-scene">
          <span className="lesson-scene-art" aria-hidden="true"><BrandCharacter expression={bloco.expressao} /></span>
          <div><p>{bloco.fala}</p></div>
        </div>
      );
  }
}

interface EtapaBlocosProps {
  etapa: EtapaAulaPublica;
  headingRef: Ref<HTMLHeadingElement>;
  onVideoAssistido: (id: string) => void;
}

/** Uma etapa da aula em blocos: título e blocos na ordem do documento. */
export function EtapaBlocos({ etapa, headingRef, onVideoAssistido }: EtapaBlocosProps) {
  return (
    <div className="lesson-page lesson-enter lesson-blocks">
      <h2 ref={headingRef} tabIndex={-1} className="lesson-display lesson-step-title">{etapa.titulo}</h2>
      {etapa.blocos.length
        ? etapa.blocos.map((bloco) => <Bloco key={bloco.id} bloco={bloco} onVideoAssistido={onVideoAssistido} />)
        : <p className="lesson-empty">Esta etapa ainda não tem conteúdo.</p>}
    </div>
  );
}

/** Ids dos vídeos obrigatórios de uma etapa. */
export const videosObrigatorios = (etapa: EtapaAulaPublica | undefined) =>
  (etapa?.blocos ?? []).filter((b) => b.tipo === 'video' && b.obrigatorio && b.url).map((b) => b.id);
