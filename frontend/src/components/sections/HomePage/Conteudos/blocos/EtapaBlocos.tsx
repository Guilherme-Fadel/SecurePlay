import { useRef, type Ref } from 'react';
import { BrandCharacter } from '@/components/shared/BrandCharacter';
import { LinhaOuvir } from '@/components/shared/OuvirButton';
import { TextoRico } from '@/components/shared/TextoRico';
import { urlSegura } from '@/lib/aulaDocumento/urlSegura';
import type { BlocoAulaPublico, EtapaAulaPublica } from '@/lib/aulaDocumento/contrato';
import { BlocoVideoAula } from './BlocoVideoAula';

function Imagem({ url, alt, ouvirAntes }: { url: string | null; alt: string; ouvirAntes?: string }) {
  const segura = urlSegura(url);
  // Quadrinho: a descrição de cada página também é lida no "Ouvir" da etapa.
  return segura
    ? <img src={segura} alt={alt} loading="lazy" decoding="async" {...(ouvirAntes !== undefined ? { 'data-ouvir': '', 'data-ouvir-antes': ouvirAntes } : {})} />
    : <div className="lesson-comic-empty" role="status">Imagem indisponível no momento.</div>;
}

function Bloco({ bloco, onVideoAssistido }: { bloco: BlocoAulaPublico; onVideoAssistido: (id: string) => void }) {
  switch (bloco.tipo) {
    case 'texto':
      return <TextoRico texto={bloco.texto} className="lesson-rich" ouvir />;
    case 'objetivo':
      return <div className="lesson-goal"><div><small data-ouvir="">Objetivo da aula</small><span data-ouvir="">{bloco.texto}</span></div></div>;
    case 'alerta':
      return <div className="lesson-alert" role="note"><div><strong data-ouvir="">Sinal de alerta</strong><span data-ouvir="">{bloco.texto}</span></div></div>;
    case 'pergunta':
      return <div className="lesson-reflect"><small data-ouvir="">Para refletir</small><p data-ouvir="">{bloco.texto}</p></div>;
    case 'imagem':
      return (
        <figure className="lesson-figure">
          <Imagem url={bloco.url} alt={bloco.alt} />
          {bloco.legenda && <figcaption data-ouvir="">{bloco.legenda}</figcaption>}
        </figure>
      );
    case 'quadrinho':
      return (
        <div className="lesson-comic lesson-comic-stack">
          {bloco.paginas.map((pagina, i) => <Imagem key={i} url={pagina.url} alt={pagina.alt} ouvirAntes={`Quadrinho, página ${i + 1}.`} />)}
        </div>
      );
    case 'video':
      return <BlocoVideoAula bloco={bloco} onAssistido={onVideoAssistido} />;
    case 'personagem':
      return (
        <div className="lesson-scene">
          <span className="lesson-scene-art" aria-hidden="true"><BrandCharacter expression={bloco.expressao} /></span>
          <div><p data-ouvir="">{bloco.fala}</p></div>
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
  const paginaRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={paginaRef} className="lesson-page lesson-enter lesson-blocks">
      <LinhaOuvir alvo={paginaRef} descricao="esta etapa da aula" className="lesson-step-head">
        <h2 ref={headingRef} tabIndex={-1} className="lesson-display lesson-step-title" data-ouvir="">{etapa.titulo}</h2>
      </LinhaOuvir>
      {etapa.blocos.length
        ? etapa.blocos.map((bloco) => <Bloco key={bloco.id} bloco={bloco} onVideoAssistido={onVideoAssistido} />)
        : <p className="lesson-empty">Esta etapa ainda não tem conteúdo.</p>}
    </div>
  );
}

/** Ids dos vídeos obrigatórios de uma etapa. */
export const videosObrigatorios = (etapa: EtapaAulaPublica | undefined) =>
  (etapa?.blocos ?? []).filter((b) => b.tipo === 'video' && b.obrigatorio && b.url).map((b) => b.id);
