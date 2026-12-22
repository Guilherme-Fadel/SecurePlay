import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ChevronDown, Menu } from 'lucide-react';
import { useEnvio } from '@/hooks/useEnvio';

/** Uma opção do menu: ação (onSelect) ou link (to, abre em nova aba se `novaAba`). */
export type AcaoDoMenu = {
  chave: string;
  rotulo: string;
  /** Se devolver uma Promise, o botão do menu fica travado até ela terminar. */
  onSelect?: () => unknown;
  to?: string;
  novaAba?: boolean;
  /** Ação que retira, remove ou revoga: fica separada e em vermelho no fim da lista. */
  perigo?: boolean;
  disabled?: boolean;
  motivo?: string;
};

type Posicao = { top: number; left: number; maxHeight: number };

const LARGURA = 220;

/** Elemento que vira o "containing block" de um position: fixed (transform, filter...), para corrigir a posição. */
function deslocamento(alvo: HTMLElement): { x: number; y: number } {
  const estilo = getComputedStyle(alvo);
  if (estilo.transform === 'none' && estilo.filter === 'none' && !/paint|layout|strict|content/.test(estilo.contain)) return { x: 0, y: 0 };
  const rect = alvo.getBoundingClientRect();
  return { x: rect.left, y: rect.top };
}

/**
 * Coluna "Ações" das listas do console: um botão só (ícone de menu) que abre as opções da linha.
 * Padrão do console: nada de vários botões por linha. Teclado: setas, Home/End, Enter, Esc.
 */
export function AdminAcoesMenu({ rotulo, acoes, texto }: {
  rotulo: string;
  acoes: Array<AcaoDoMenu | false | null | undefined>;
  /** Botão com texto (ex.: "Mais ações" na barra de uma lista), no lugar do ícone da linha. */
  texto?: string;
}) {
  const itens = acoes.filter((a): a is AcaoDoMenu => Boolean(a));
  const comuns = itens.filter((a) => !a.perigo);
  const perigosas = itens.filter((a) => a.perigo);
  const ordenadas = [...comuns, ...perigosas];
  const [aberto, setAberto] = useState(false);
  const [posicao, setPosicao] = useState<Posicao | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const [alvo, setAlvo] = useState<HTMLElement | null>(null);
  const id = useId();
  const { enviando, enviar } = useEnvio();

  const fechar = (devolverFoco = true) => {
    setAberto(false);
    if (devolverFoco) botao.current?.focus();
  };

  useLayoutEffect(() => {
    if (!aberto) return;
    const container = (botao.current?.closest('[role="dialog"]') as HTMLElement | null) ?? (document.querySelector('.admin-console') as HTMLElement | null) ?? document.body;
    setAlvo(container);
    const atualizar = () => {
      const rect = botao.current?.getBoundingClientRect();
      if (!rect) return;
      const altura = painel.current?.offsetHeight ?? ordenadas.length * 38 + 16;
      const abaixo = window.innerHeight - rect.bottom - 12;
      const acima = rect.top - 12;
      const paraCima = abaixo < Math.min(altura, 240) && acima > abaixo;
      const maxHeight = Math.max(120, Math.min(360, paraCima ? acima : abaixo));
      const top = paraCima ? Math.max(12, rect.top - Math.min(altura, maxHeight) - 6) : rect.bottom + 6;
      // Botão na metade esquerda (cartões do celular): o menu cresce para a direita; senão, alinha pela direita do botão.
      const preferida = rect.left + rect.width / 2 < window.innerWidth / 2 ? rect.left : rect.right - LARGURA;
      const left = Math.max(12, Math.min(preferida, window.innerWidth - LARGURA - 12));
      const ajuste = deslocamento(container);
      setPosicao({ top: top - ajuste.y, left: left - ajuste.x, maxHeight });
    };
    atualizar();
    const raf = requestAnimationFrame(atualizar);
    window.addEventListener('resize', atualizar);
    window.addEventListener('scroll', atualizar, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', atualizar); window.removeEventListener('scroll', atualizar, true); };
  }, [aberto, ordenadas.length]);

  useEffect(() => {
    if (!aberto) return;
    const primeiro = painel.current?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])');
    primeiro?.focus();
    const fora = (event: PointerEvent) => {
      const no = event.target as Node;
      if (!botao.current?.contains(no) && !painel.current?.contains(no)) setAberto(false);
    };
    document.addEventListener('pointerdown', fora);
    return () => document.removeEventListener('pointerdown', fora);
  }, [aberto, alvo]);

  if (itens.length === 0) return null;

  const mover = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const lista = [...(painel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];
    const atual = lista.indexOf(document.activeElement as HTMLElement);
    let proximo = -1;
    if (event.key === 'ArrowDown') proximo = (atual + 1) % lista.length;
    else if (event.key === 'ArrowUp') proximo = (atual - 1 + lista.length) % lista.length;
    else if (event.key === 'Home') proximo = 0;
    else if (event.key === 'End') proximo = lista.length - 1;
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); fechar(); return; }
    else if (event.key === 'Tab') { fechar(false); return; }
    if (proximo >= 0) { event.preventDefault(); lista[proximo]?.focus(); }
  };

  const escolher = (acao: AcaoDoMenu) => {
    if (acao.disabled || enviando) return;
    fechar(true); // foco volta ao botão: a janela que a ação abrir devolve o foco para ele ao fechar
    const retorno = acao.onSelect?.();
    if (retorno instanceof Promise) void enviar(() => retorno).catch(() => undefined);
  };

  const item = (acao: AcaoDoMenu) => {
    const classe = `admin-acoes-item${acao.perigo ? ' is-perigo' : ''}`;
    if (acao.to && !acao.disabled) {
      return <Link key={acao.chave} role="menuitem" tabIndex={-1} className={classe} to={acao.to}
        target={acao.novaAba ? '_blank' : undefined} rel={acao.novaAba ? 'noopener' : undefined} onClick={() => fechar(false)}>{acao.rotulo}</Link>;
    }
    return <button key={acao.chave} type="button" role="menuitem" tabIndex={-1} className={classe}
      aria-disabled={acao.disabled || undefined} title={acao.disabled ? acao.motivo : undefined} onClick={() => escolher(acao)}>
      {acao.rotulo}{acao.disabled && acao.motivo && <small>{acao.motivo}</small>}
    </button>;
  };

  return <>
    <button ref={botao} type="button" className={texto ? 'app-button app-button--secondary app-button--control admin-acoes-botao admin-acoes-botao-texto' : 'admin-grid-icon-action admin-acoes-botao'} aria-label={texto ? undefined : `Ações de ${rotulo}`} title={texto ? undefined : 'Ações'}
      disabled={enviando} aria-busy={enviando || undefined}
      aria-haspopup="menu" aria-expanded={aberto} aria-controls={aberto ? id : undefined}
      onClick={() => setAberto((a) => !a)}
      onKeyDown={(event) => { if (event.key === 'ArrowDown' && !aberto) { event.preventDefault(); setAberto(true); } }}>
      {texto ? <><span>{texto}</span><ChevronDown size={15} aria-hidden="true" /></> : <Menu size={16} aria-hidden="true" />}
    </button>
    {aberto && alvo && createPortal(<div ref={painel} id={id} role="menu" aria-label={`Ações de ${rotulo}`} className="admin-acoes-menu"
      style={{ position: 'fixed', top: posicao?.top ?? -9999, left: posicao?.left ?? -9999, width: LARGURA, maxHeight: posicao?.maxHeight }}
      onKeyDown={mover}>
      {comuns.map(item)}
      {comuns.length > 0 && perigosas.length > 0 && <div className="admin-acoes-separador" role="separator" />}
      {perigosas.map(item)}
    </div>, alvo)}
  </>;
}
