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

export function TextoRico({ texto, className }: { texto: string; className?: string }) {
  const blocos = lerTextoRico(texto);
  return (
    <div className={className}>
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
