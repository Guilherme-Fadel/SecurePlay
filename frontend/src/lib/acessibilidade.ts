/**
 * Acessibilidade e modo leitura (P10): modelo das preferências da conta, espelho
 * no localStorage e aplicação como atributos no <html>. Sem dependências: o
 * script inline do index.html repete a mesma regra antes da pintura, e os testes
 * (scripts/test-acessibilidade.cjs) carregam este arquivo direto.
 */

export type NivelTexto = 0 | 1 | 2;

export interface PreferenciasAcessibilidade {
  /** 0 = normal, 1 = grande, 2 = muito grande. */
  texto: NivelTexto;
  alto_contraste: boolean;
  /** Liga a redução; desligado ainda segue o `prefers-reduced-motion` do aparelho. */
  menos_animacoes: boolean;
  fonte_leitura: boolean;
  /** Mostra os botões "Ouvir" (Web Speech API do navegador). */
  leitura_voz: boolean;
}

export const A11Y_STORAGE_KEY = 'secureplay-a11y';

/** Âncora do bloco Acessibilidade no perfil (/perfil#acessibilidade), usada pelo atalho do menu da conta. */
export const ACESSIBILIDADE_ANCORA = 'acessibilidade';

export const PREFERENCIAS_PADRAO: Readonly<PreferenciasAcessibilidade> = Object.freeze({
  texto: 0,
  alto_contraste: false,
  menos_animacoes: false,
  fonte_leitura: false,
  leitura_voz: false,
});

/** Rótulos dos tamanhos, na ordem dos níveis. */
export const TAMANHOS_TEXTO: ReadonlyArray<{ nivel: NivelTexto; rotulo: string }> = [
  { nivel: 0, rotulo: 'Normal' },
  { nivel: 1, rotulo: 'Grande' },
  { nivel: 2, rotulo: 'Muito grande' },
];

/** Aceita qualquer coisa (resposta da API, JSON do armazenamento) e devolve um conjunto válido. */
export function normalizarPreferencias(valor: unknown): PreferenciasAcessibilidade {
  const v = (valor && typeof valor === 'object' ? valor : {}) as Record<string, unknown>;
  const texto = Number(v.texto);
  return {
    texto: texto === 1 || texto === 2 ? texto : 0,
    alto_contraste: v.alto_contraste === true,
    menos_animacoes: v.menos_animacoes === true,
    fonte_leitura: v.fonte_leitura === true,
    leitura_voz: v.leitura_voz === true,
  };
}

export function mesmasPreferencias(a: PreferenciasAcessibilidade, b: PreferenciasAcessibilidade): boolean {
  return a.texto === b.texto
    && a.alto_contraste === b.alto_contraste
    && a.menos_animacoes === b.menos_animacoes
    && a.fonte_leitura === b.fonte_leitura
    && a.leitura_voz === b.leitura_voz;
}

type Armazenamento = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function lerPreferenciasLocais(storage: Armazenamento | null | undefined): PreferenciasAcessibilidade {
  try {
    const bruto = storage?.getItem(A11Y_STORAGE_KEY);
    return normalizarPreferencias(bruto ? JSON.parse(bruto) : null);
  } catch {
    return { ...PREFERENCIAS_PADRAO };
  }
}

/** Grava o espelho; o padrão não ocupa espaço (remove a chave). */
export function gravarPreferenciasLocais(storage: Armazenamento | null | undefined, prefs: PreferenciasAcessibilidade) {
  try {
    if (mesmasPreferencias(prefs, PREFERENCIAS_PADRAO)) storage?.removeItem(A11Y_STORAGE_KEY);
    else storage?.setItem(A11Y_STORAGE_KEY, JSON.stringify(normalizarPreferencias(prefs)));
  } catch {
    // Sem armazenamento (modo privado): vale só nesta visita.
  }
}

/**
 * Atributos do <html> para cada preferência (null = remover). O CSS em
 * styles/acessibilidade.css só lê estes atributos; nenhum componente precisa saber.
 */
export function atributosDoRoot(prefs: PreferenciasAcessibilidade): Record<string, string | null> {
  return {
    'data-a11y-texto': prefs.texto ? String(prefs.texto) : null,
    'data-a11y-contraste': prefs.alto_contraste ? 'alto' : null,
    'data-a11y-movimento': prefs.menos_animacoes ? 'reduzido' : null,
    'data-a11y-fonte': prefs.fonte_leitura ? 'leitura' : null,
    'data-a11y-voz': prefs.leitura_voz ? 'ligada' : null,
  };
}

export function aplicarNoRoot(root: Pick<Element, 'setAttribute' | 'removeAttribute'>, prefs: PreferenciasAcessibilidade) {
  for (const [nome, valor] of Object.entries(atributosDoRoot(prefs))) {
    if (valor === null) root.removeAttribute(nome);
    else root.setAttribute(nome, valor);
  }
}
