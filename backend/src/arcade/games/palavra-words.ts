import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PALAVRA_ANSWERS } from './palavra-answers';

export { PALAVRA_ANSWERS, type PalavraEntry } from './palavra-answers';

export const PALAVRA_WORD_LENGTH = 5;
export const PALAVRA_MAX_ATTEMPTS = 6;

/** Palavra sorteada para uma partida, com uma das dicas dela. */
export interface PalavraAnswer {
  word: string;
  hint: string;
}

/** Tentativas erradas antes de a dica ir para o navegador. */
export const PALAVRA_HINT_AFTER_WRONG = 3;

/** Tentativas comuns entre crianças que o dicionário gerado não traz (plural, sem acento). */
const EXTRA_VALID_GUESSES = [
  'AGORA',
  'ALUNO',
  'ANTES',
  'APOIO',
  'BOLAS',
  'CABOS',
  'CAIXA',
  'CALMA',
  'CANAL',
  'CARTA',
  'CINCO',
  'CLARO',
  'COISA',
  'CORES',
  'CONTA',
  'COPIA',
  'CUIDA',
  'FALAR',
  'FRASE',
  'IDEIA',
  'LETRA',
  'LIGAR',
  'LIVRO',
  'MAGIA',
  'MUNDO',
  'NOMES',
  'PASTA',
  'TEXTO',
];

const DICTIONARY_NAME = 'palavra-valid-words-5.txt';
/**
 * Copiado pelo `nest build` (assets do nest-cli.json). Ao lado do JS no build da imagem
 * (só `src`); quando o build local inclui `scripts/`, o JS vai para `dist/src` e o
 * asset continua em `dist/arcade/games`.
 */
const DICTIONARY_CANDIDATES = [
  join(__dirname, DICTIONARY_NAME),
  join(__dirname, '..', '..', '..', 'arcade', 'games', DICTIONARY_NAME),
];
const WORD_PATTERN = /^[A-Z]{5}$/;

let dictionary: ReadonlySet<string> | null = null;

/** Sem acento, maiúscula e sem espaços nas pontas: "Botão" e "BOTAO" são a mesma tentativa. */
export function normalizePalavraWord(word: string): string {
  return word.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

export function isPalavraShape(word: string): boolean {
  return WORD_PATTERN.test(word);
}

function loadDictionary(): ReadonlySet<string> {
  if (dictionary) return dictionary;
  const words = new Set<string>();
  const file =
    DICTIONARY_CANDIDATES.find((path) => existsSync(path)) ??
    DICTIONARY_CANDIDATES[0];
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const word = line.trim();
    if (isPalavraShape(word)) words.add(word);
  }
  for (const { word } of PALAVRA_ANSWERS) words.add(word);
  for (const word of EXTRA_VALID_GUESSES) words.add(word);
  dictionary = words;
  return dictionary;
}

/** Palavra aceita como tentativa: dicionário PT/EN gerado, respostas e extras infantis. */
export function isValidPalavraWord(word: string): boolean {
  return isPalavraShape(word) && loadDictionary().has(word);
}
