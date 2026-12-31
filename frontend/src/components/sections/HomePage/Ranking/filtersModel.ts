import type { EmpresaAdministravel } from '@/services/admin';
import type { RankingMode, RankingSeasonOption } from '@/services/dashboard';
import { completenessLabel, type RankingScope } from './rankingModel';

export interface FilterChoice { value: string; label: string }

const GLOBAL = 'global';
const COMPANY = 'company';
const COMPANY_PREFIX = 'empresa:';
const SEASON_PREFIX = 'season:';

/**
 * Opções de "Placar de". O admin da plataforma escolhe entre "Todas as escolas" e cada escola; os demais,
 * entre "Minha escola" e "Todas as escolas" (sem instituição, "Minha escola" some). Com uma opção só o
 * campo não aparece e a escola fica no subtítulo do placar.
 */
export function scopeChoices(input: { scopes: RankingScope[]; scope: RankingScope; companyBlocked: boolean; companies: Pick<EmpresaAdministravel, 'id' | 'nome'>[] }): FilterChoice[] {
  const global = input.scopes.includes('global') ? [{ value: GLOBAL, label: 'Todas as escolas' }] : [];
  if (input.companies.length > 0) {
    return [...global, ...input.companies.map((company) => ({ value: `${COMPANY_PREFIX}${company.id}`, label: company.nome }))];
  }
  const mine = input.companyBlocked && input.scope !== 'company' ? [] : [{ value: COMPANY, label: 'Minha escola' }];
  return [...mine, ...global];
}

/** Valor do seletor "Placar de" para o escopo (e a empresa do admin) em uso. */
export function scopeValue(scope: RankingScope, adminCompanies: boolean, companyId: number | undefined): string {
  if (!adminCompanies || scope === 'global') return scope;
  return companyId === undefined ? '' : `${COMPANY_PREFIX}${companyId}`;
}

/** O que escolher uma opção de "Placar de" muda: o escopo e, para o admin, a empresa. */
export function readScope(value: string): { scope: RankingScope; companyId?: number } {
  if (value === GLOBAL) return { scope: 'global' };
  return value.startsWith(COMPANY_PREFIX) ? { scope: 'company', companyId: Number(value.slice(COMPANY_PREFIX.length)) } : { scope: 'company' };
}

/** Opções de "Período": a temporada em andamento, as encerradas pelo nome e "Desde o início". */
export function periodChoices(currentSeasonName: string, closedSeasons: RankingSeasonOption[]): FilterChoice[] {
  return [
    { value: 'current', label: `${currentSeasonName} · atual` },
    ...closedSeasons.map((option) => ({
      value: `${SEASON_PREFIX}${option.id}`,
      label: option.completeness === 'complete' ? option.name : `${option.name} · ${completenessLabel(option.completeness)}`,
    })),
    { value: 'total', label: 'Desde o início' },
  ];
}

export function periodValue(mode: RankingMode, seasonId: string): string {
  if (mode !== 'season') return mode;
  return seasonId ? `${SEASON_PREFIX}${seasonId}` : '';
}

export function readPeriod(value: string): { mode: RankingMode; seasonId?: string } {
  if (value === 'current' || value === 'total') return { mode: value };
  return { mode: 'season', seasonId: value.slice(SEASON_PREFIX.length) };
}

/** Nome da temporada em andamento, para "Temporada 4 · atual". */
export function currentSeasonName(options: RankingSeasonOption[]): string {
  return options.find((option) => option.status === 'active')?.name ?? 'Temporada atual';
}
