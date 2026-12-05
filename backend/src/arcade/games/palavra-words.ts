import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const PALAVRA_WORD_LENGTH = 5;
export const PALAVRA_MAX_ATTEMPTS = 6;

export interface PalavraAnswer {
  word: string;
  hint: string;
}

/** Palavras sorteadas pelo servidor. Nunca vão para o navegador antes do fim da partida. */
export const PALAVRA_ANSWERS: readonly PalavraAnswer[] = [
  { word: 'SENHA', hint: 'Ela protege a sua conta. Não conte para ninguém.' },
  {
    word: 'VIRUS',
    hint: 'Um programa perigoso que pode deixar o computador doente.',
  },
  { word: 'EMAIL', hint: 'Uma mensagem que chega pela internet.' },
  {
    word: 'NUVEM',
    hint: 'Lugar na internet onde arquivos podem ficar guardados.',
  },
  { word: 'DADOS', hint: 'Informações que devemos cuidar com atenção.' },
  { word: 'REDES', hint: 'Lugares da internet para conversar e compartilhar.' },
  { word: 'JOGOS', hint: 'Missões divertidas para aprender brincando.' },
  { word: 'VIDEO', hint: 'Imagem que se mexe na tela.' },
  {
    word: 'MOUSE',
    hint: 'Ajudante usado para apontar e clicar no computador.',
  },
  {
    word: 'PIXEL',
    hint: 'Pequeno quadradinho que ajuda a formar uma imagem na tela.',
  },
  {
    word: 'BOTAO',
    hint: 'Você aperta este item para fazer algo acontecer na tela.',
  },
  {
    word: 'FOTOS',
    hint: 'Imagens de momentos que merecem cuidado ao compartilhar.',
  },
  { word: 'CHAVE', hint: 'Também pode ser uma forma de abrir algo protegido.' },
  { word: 'SITES', hint: 'Páginas que visitamos na internet.' },
  { word: 'AVISO', hint: 'Um sinal importante para parar e prestar atenção.' },
  {
    word: 'SINAL',
    hint: 'Algo que pode mostrar se uma mensagem é segura ou estranha.',
  },
  { word: 'DICAS', hint: 'Pequenas ajudas para descobrir uma resposta.' },
  { word: 'AMIGO', hint: 'Pessoa que respeita você e suas informações.' },
  { word: 'GRUPO', hint: 'Pessoas reunidas para aprender ou brincar juntas.' },
  { word: 'TELAS', hint: 'Elas mostram imagens, jogos e mensagens.' },
];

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
