import type { ReactNode } from 'react';
import { AppFiltrosCompactos } from '@/components/ui/forms/AppFiltrosCompactos';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { useTelaPequena } from '@/hooks/useTelaPequena';
import type { EmpresaAdministravel } from '@/services/admin';
import type { RankingCategory, RankingMode, RankingSeasonOption, RankingUnit } from '@/services/dashboard';
import { CATEGORY_TABS, UNIT_TABS } from './boardModel';
import { periodChoices, periodValue, readPeriod, readScope, scopeChoices, scopeValue } from './filtersModel';
import type { RankingScope } from './rankingModel';

interface Choice<T extends string> { value: T; label: string; disabled?: boolean }

function Group<T extends string>({ label, className, options, value, onChange }: { label: string; className: string; options: readonly Choice<T>[]; value: T | ''; onChange: (value: T) => void }) {
  return (
    <div className={className} role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} disabled={option.disabled} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export interface ScoreboardFiltersProps {
  scopes: RankingScope[];
  scope: RankingScope;
  onScopeChange: (scope: RankingScope) => void;
  /** O aluno não tem instituição: "Minha escola" some fora dela. */
  companyBlocked: boolean;
  unit: RankingUnit;
  onUnitChange: (unit: RankingUnit) => void;
  category: RankingCategory;
  onCategoryChange: (category: RankingCategory) => void;
  mode: RankingMode;
  onModeChange: (mode: RankingMode) => void;
  /** Nome da temporada em andamento ("Temporada 4"), para o seletor de período. */
  currentSeasonName: string;
  closedSeasons: RankingSeasonOption[];
  selectedSeasonId: string;
  onSeasonChange: (id: string) => void;
  /** Só platform_admin: escolhe de qual empresa ver o ranking. */
  companies: EmpresaAdministravel[];
  companyId: number | undefined;
  onCompanyChange: (id: number) => void;
}

/**
 * Filtros dentro do placar, um por pergunta: "Placar de" (escola), "Período" (seletores), quem aparece
 * (Alunos | Turmas) e a categoria em abas coladas na tabela. O layout muda pela largura do cartão (CSS);
 * no celular só as abas ficam à vista, com um resumo do que está aplicado, e o resto vai para Filtros.
 * O mesmo bloco fica montado nos estados de carregar, erro e vazio, então trocar um filtro não tira o foco.
 */
export function ScoreboardFilters(props: ScoreboardFiltersProps) {
  const { scope, mode, closedSeasons, selectedSeasonId, companies, companyId } = props;
  const pequena = useTelaPequena();
  const escopos = scopeChoices(props);
  const comEscopo = escopos.length > 1;
  const escopoAtual = scopeValue(scope, companies.length > 0, companyId);
  const periodos = periodChoices(props.currentSeasonName, closedSeasons);
  const periodoAtual = periodValue(mode, selectedSeasonId);

  const mudarEscopo = (value: string) => {
    const next = readScope(value);
    props.onScopeChange(next.scope);
    if (next.companyId !== undefined) props.onCompanyChange(next.companyId);
  };
  const mudarPeriodo = (value: string) => {
    const next = readPeriod(value);
    if (next.seasonId) props.onSeasonChange(next.seasonId);
    props.onModeChange(next.mode);
  };

  const campoEscopo = comEscopo && (
    <label className="sb-campo sb-campo-escopo">
      <span className="sb-campo-rotulo">Placar de</span>
      <AppSelect value={escopoAtual} onChange={(event) => mudarEscopo(event.target.value)}>
        {escopos.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </AppSelect>
    </label>
  );
  const campoPeriodo = (
    <label className="sb-campo sb-campo-periodo">
      <span className="sb-campo-rotulo">Período</span>
      <AppSelect value={periodoAtual} onChange={(event) => mudarPeriodo(event.target.value)}>
        {periodos.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </AppSelect>
    </label>
  );
  const campoQuem = (
    <div className="sb-campo sb-campo-quem">
      <span className="sb-campo-rotulo" aria-hidden="true">Mostrar</span>
      <Group label="Quem aparece no placar" className="sb-seg" options={UNIT_TABS} value={props.unit} onChange={props.onUnitChange} />
    </div>
  );
  const abas = <Group label="Categoria do placar" className="sb-tabs" options={CATEGORY_TABS} value={props.category} onChange={props.onCategoryChange} />;

  if (pequena) {
    const resumo = [
      comEscopo ? escopos.find((option) => option.value === escopoAtual)?.label : undefined,
      periodos.find((option) => option.value === periodoAtual)?.label ?? props.currentSeasonName,
      UNIT_TABS.find((option) => option.value === props.unit)?.label,
    ];
    return <FiltrosNoCelular filters={props} contaEscopo={comEscopo && companies.length === 0} resumo={resumo} campos={<>{campoEscopo}{campoPeriodo}{campoQuem}</>} abas={abas} />;
  }
  return (
    <div className={`sb-filters${comEscopo ? '' : ' is-sem-escopo'}`}>
      {campoEscopo}
      {campoPeriodo}
      {campoQuem}
      {abas}
    </div>
  );
}

interface FiltrosNoCelularProps {
  filters: ScoreboardFiltersProps;
  /** A escola conta como filtro em uso (aluno fora de "Minha escola"); a escolha do admin não conta. */
  contaEscopo: boolean;
  resumo: (string | undefined)[];
  campos: ReactNode;
  abas: ReactNode;
}

/** Celular: abas à vista e um resumo do que está aplicado; escola, período e quem ficam no botão Filtros. */
function FiltrosNoCelular({ filters, contaEscopo, resumo, campos, abas }: FiltrosNoCelularProps) {
  const padraoEscopo: RankingScope = filters.scopes.includes('company') ? 'company' : filters.scopes[0];
  const ativos = Number(contaEscopo && filters.scope !== padraoEscopo) + Number(filters.unit !== 'students') + Number(filters.mode !== 'current');
  const [principal, ...resto] = resumo.filter(Boolean);
  const limpar = () => { filters.onScopeChange(padraoEscopo); filters.onUnitChange('students'); filters.onModeChange('current'); };
  return (
    <div className="sb-filters is-compacto">
      <p className="sb-resumo" aria-live="polite">
        <strong>{principal}</strong>
        <span>{resto.join(' · ')}</span>
      </p>
      <AppFiltrosCompactos className="sb-filtros-botao" ativos={ativos} onLimpar={limpar}>{campos}</AppFiltrosCompactos>
      {abas}
    </div>
  );
}
