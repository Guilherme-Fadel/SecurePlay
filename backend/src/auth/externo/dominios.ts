import { BadRequestException } from '@nestjs/common';

export const MAX_DOMINIOS = 10;

/** Provedores de e-mail pessoal: nunca são domínio de escola. */
const DOMINIOS_PESSOAIS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'yahoo.com.br',
  'icloud.com',
  'uol.com.br',
  'bol.com.br',
  'terra.com.br',
]);

const DOMINIO =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Lista lida do banco (JSON): só textos válidos, sem repetição. */
export function dominiosDoBanco(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return [
    ...new Set(
      valor
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().toLowerCase())
        .filter((item) => DOMINIO.test(item)),
    ),
  ];
}

/**
 * Normaliza a lista enviada pela gestão: minúsculas, sem `@` inicial nem
 * repetição. Recusa domínio inválido, de e-mail pessoal ou lista longa demais.
 */
export function normalizarDominios(valor: unknown): string[] {
  if (!Array.isArray(valor))
    throw new BadRequestException('Envie a lista de domínios.');
  const dominios = [
    ...new Set(
      valor.map((item) =>
        typeof item === 'string'
          ? item.trim().toLowerCase().replace(/^@/, '')
          : '',
      ),
    ),
  ].filter(Boolean);
  if (dominios.length > MAX_DOMINIOS)
    throw new BadRequestException(`Use no máximo ${MAX_DOMINIOS} domínios.`);
  for (const dominio of dominios) {
    if (!DOMINIO.test(dominio))
      throw new BadRequestException(
        `Domínio inválido: ${dominio.slice(0, 80)}`,
      );
    if (DOMINIOS_PESSOAIS.has(dominio))
      throw new BadRequestException(
        `${dominio} é um e-mail pessoal. Use o domínio do Google Workspace da escola.`,
      );
  }
  return dominios;
}
