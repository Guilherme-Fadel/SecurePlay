/**
 * Versão vigente da Política de Privacidade e dos Termos de Uso. Ao mudar o texto
 * (frontend/src/components/shared/LegalDocuments.tsx), altere esta data: o aceite
 * de cada conta guarda a versão que ela viu.
 */
export const TERMOS_VERSAO = '2026-12-04';

/** Situação do consentimento do responsável (LGPD, art. 14) para menores de 13 anos. */
export const CONSENTIMENTO_STATUS = [
  'nao_exigido',
  'pendente',
  'confirmado',
  'revogado',
] as const;
export type ConsentimentoStatus = (typeof CONSENTIMENTO_STATUS)[number];

export const IDADE_CONSENTIMENTO = 13;

/** Idade completa em anos numa data de referência; nula sem data de nascimento válida. */
export function idadeEm(nascimento: string | null, referencia = new Date()) {
  if (!nascimento) return null;
  const [ano, mes, dia] = nascimento.slice(0, 10).split('-').map(Number);
  if (!ano || !mes || !dia) return null;
  let idade = referencia.getUTCFullYear() - ano;
  const antesDoAniversario =
    referencia.getUTCMonth() + 1 < mes ||
    (referencia.getUTCMonth() + 1 === mes && referencia.getUTCDate() < dia);
  if (antesDoAniversario) idade -= 1;
  return idade;
}
