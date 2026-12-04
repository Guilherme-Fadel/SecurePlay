/**
 * Cor de cada carta pela paleta fixa da marca (D15): não usa `color`/`colorDark`
 * do banco, que são seeds antigos. Cada tom vira `data-tone` e o CSS
 * (`game-deck.css`) define faixa, janela da arte e tinta do texto.
 */
export type DeckTone = 'orange' | 'red' | 'pink' | 'blue' | 'yellow';

const TONE_BY_SLUG: Record<string, DeckTone> = {
  'quiz-relampago': 'orange',
  'caca-phishing': 'red',
  'classificacao-dados': 'pink',
  termotech: 'blue',
};

/** Slug desconhecido usa o amarelo da marca. */
export function deckToneFor(slug: string): DeckTone {
  return TONE_BY_SLUG[slug] ?? 'yellow';
}

