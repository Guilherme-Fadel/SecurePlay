import { Fragment, type ReactNode } from 'react';
import { lerTextoRico, type TrechoTexto } from '@/lib/aulaDocumento/textoRico';

/**
 * Renderiza o texto de um bloco de aula. Só texto vira filho dos elementos;
 * nunca use dangerouslySetInnerHTML aqui (a regra de lint também impede).
 */
function Trechos({ trechos }: { trechos: TrechoTexto[] }) {
  return (
    <>
      {trechos.map((trecho, i) => {
        let conteudo: ReactNode = trecho.texto;
        if (trecho.italico) conteudo = <em>{conteudo}</em>;
        if (trecho.negrito) conteudo = <strong>{conteudo}</strong>;
        return <Fragment key={i}>{conteudo}</Fragment>;
      })}
    </>
  );
}

/** `ouvir`: marca o texto para o botão "Ouvir" (lido por parágrafo e item de lista). */
export function TextoRico({ texto, className, ouvir }: { texto: string; className?: string; ouvir?: boolean }) {
  const blocos = lerTextoRico(texto);
  return (
    <div className={className} data-ouvir={ouvir ? '' : undefined}>
      {blocos.map((bloco, i) =>
        bloco.tipo === 'paragrafo' ? (
          <p key={i}><Trechos trechos={bloco.trechos} /></p>
        ) : (
          <ul key={i}>
            {bloco.itens.map((item, j) => <li key={j}><Trechos trechos={item} /></li>)}
          </ul>
        ),
      )}
    </div>
  );
}
