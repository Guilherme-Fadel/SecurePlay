import { useId, useRef, useState, type CSSProperties } from 'react';
import { EXPLICACOES, type ChaveExplicacao } from './painelExplicacoes';

const LARGURA = 320;
const MARGEM = 16;

/** "i" informativo: abre ao passar o mouse, focar ou tocar; Esc fecha. O balão fica sempre dentro da tela. */
export function PainelInfo({ chave, rotulo }: { chave: ChaveExplicacao; rotulo: string }) {
  const id = useId();
  const botao = useRef<HTMLButtonElement>(null);
  const [posicao, setPosicao] = useState<CSSProperties | null>(null);
  const e = EXPLICACOES[chave];
  const abrir = () => {
    const r = botao.current?.getBoundingClientRect();
    if (!r) return;
    const largura = Math.min(LARGURA, window.innerWidth - MARGEM * 2);
    const left = Math.min(Math.max(MARGEM, r.left - 12), window.innerWidth - largura - MARGEM);
    const abaixo = window.innerHeight - r.bottom > 260 || r.top < 260;
    setPosicao(abaixo ? { left, top: r.bottom + 8, width: largura } : { left, bottom: window.innerHeight - r.top + 8, width: largura });
  };
  const fechar = () => setPosicao(null);
  return <span className="painel-info" onMouseEnter={abrir} onMouseLeave={fechar} onFocus={abrir} onBlur={fechar}
    onKeyDown={(ev) => { if (ev.key === 'Escape') { fechar(); ev.stopPropagation(); } }}>
    <button ref={botao} type="button" className="painel-info-botao" aria-label={`Como é calculado: ${rotulo}`} aria-expanded={posicao !== null} aria-controls={id} onClick={() => (posicao ? fechar() : abrir())}>i</button>
    <span id={id} role="tooltip" className={`painel-info-balao${posicao ? ' is-aberto' : ''}`} style={posicao ?? undefined}>
      <b>Para que serve</b><span>{e.para}</span>
      <b>Dados usados</b><span>{e.dados}</span>
      <b>Como é calculado</b><span>{e.calculo}</span>
    </span>
  </span>;
}
