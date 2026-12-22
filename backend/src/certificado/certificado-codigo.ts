import { randomBytes } from 'crypto';

/** 32 símbolos sem 0/O e 1/I: dá para ditar e digitar sem confusão. */
export const ALFABETO_CODIGO = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const TAMANHO = 10;
export const FORMATO_CODIGO = /^SP-[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/;

/** `SP-XXXXX-XXXXX`: 10 símbolos aleatórios (50 bits) do gerador do sistema. */
export function gerarCodigo(
  bytes: (n: number) => Buffer = randomBytes,
): string {
  const sorteio = bytes(TAMANHO);
  let corpo = '';
  // 256 é múltiplo de 32: o resto da divisão não favorece nenhum símbolo.
  for (let i = 0; i < TAMANHO; i++)
    corpo += ALFABETO_CODIGO[sorteio[i] % ALFABETO_CODIGO.length];
  return `SP-${corpo.slice(0, 5)}-${corpo.slice(5)}`;
}

/**
 * Aceita o código como a pessoa digitar (minúsculas, espaços, sem hífens ou sem
 * o `SP`). Devolve o formato gravado ou `null` quando não pode ser um código.
 */
export function normalizarCodigo(entrada: unknown): string | null {
  if (typeof entrada !== 'string' || entrada.length > 40) return null;
  let limpo = entrada.toUpperCase().replace(/[\s-]/g, '');
  if (limpo.length === TAMANHO + 2 && limpo.startsWith('SP'))
    limpo = limpo.slice(2);
  if (limpo.length !== TAMANHO) return null;
  const codigo = `SP-${limpo.slice(0, 5)}-${limpo.slice(5)}`;
  return FORMATO_CODIGO.test(codigo) ? codigo : null;
}

const PARTICULAS = new Set(['da', 'das', 'de', 'do', 'dos', 'e', "d'"]);

/** Só as iniciais (`A. C. S.`): a verificação pública nunca mostra o nome. */
export function iniciais(nome: string | null | undefined): string {
  const partes = String(nome ?? '')
    .trim()
    .split(/\s+/)
    .filter((parte) => parte && !PARTICULAS.has(parte.toLowerCase()));
  const letras = partes
    .map((parte) => Array.from(parte).find((c) => /\p{L}/u.test(c)))
    .filter((letra): letra is string => !!letra)
    .map((letra) => `${letra.toLocaleUpperCase('pt-BR')}.`);
  return letras.join(' ');
}

/**
 * Nome impresso: o nome real da conta (o aluno e a gestão podem vê-lo) e, sem
 * nome, o apelido aprovado. Nunca fica vazio.
 */
export function nomeNoCertificado(usuario: {
  name?: string | null;
  nickname?: string | null;
}): string {
  const nome = String(usuario.name ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (nome) return nome.slice(0, 100);
  const apelido = String(usuario.nickname ?? '').trim();
  return apelido ? apelido.slice(0, 100) : 'Estudante';
}
