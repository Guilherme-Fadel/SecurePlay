import { useState } from 'react';
import { AppFiltrosCompactos } from '@/components/ui/forms/AppFiltrosCompactos';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppSearchInput } from '@/components/ui/forms/AppSearchInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { CollectibleSkeletons, NewCollectibleCard } from '@/components/admin/collectibles/CollectibleCard';
import { CollectibleFeedFooter } from '@/components/admin/collectibles/CollectibleFeedFooter';
import { useAdminListFilters } from '@/hooks/useAdminListFilters';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { cn } from '@/lib/utils';
import { archiveAdminAchievement, publishAdminAchievement, type AdminAchievement } from '@/services/adminAchievements';
import { CATEGORIES, categoryName, hasActiveFilter, listQuery, STATUS_FILTERS } from './adminAchievementsModel';
import { AchievementCard } from './AchievementCard';
import { useAchievementFeed } from './useAchievementFeed';

type Feedback = { text: string; error?: boolean };

/** Ativar direto; desativar pede confirmação (some para quem não ganhou). O backend confere dependências. */
function useAchievementToggle(onChanged: (row: AdminAchievement) => void) {
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  const toggle = async (row: AdminAchievement) => {
    const activating = !row.active;
    if (!activating && !window.confirm('Desativar esta conquista? Ela some para quem ainda não ganhou; quem já ganhou continua com ela.')) return;
    setBusy(true); setFeedback(null);
    try {
      onChanged(await (activating ? publishAdminAchievement(row.id) : archiveAdminAchievement(row.id)));
      setFeedback({ text: `Conquista ${activating ? 'ativada' : 'desativada'}.` });
    } catch (error) {
      setFeedback({ text: mensagemDeErro(error, `Não foi possível ${activating ? 'ativar' : 'desativar'}.`), error: true });
    } finally { setBusy(false); }
  };
  return { toggle, busy, feedback };
}

interface GridProps {
  feed: ReturnType<typeof useAchievementFeed>;
  busy: boolean;
  emptyText: string;
  onCreate: () => void;
  onEdit: (row: AdminAchievement) => void;
  onToggle: (row: AdminAchievement) => void;
}

/** Grade de cartões com carregando (silhuetas), erro com nova tentativa, vazio e o rodapé dos lotes. */
function AchievementGrid({ feed, busy, emptyText, onCreate, onEdit, onToggle }: GridProps) {
  if (feed.failed) return <div className="collectible-board"><div className="admin-data-grid-state is-error" role="alert"><span>Não foi possível carregar as conquistas.</span><AppButton variant="secondary" onClick={feed.retry}>Tentar novamente</AppButton></div></div>;
  const ready = !feed.loading;
  return <div className="collectible-board">
    {feed.loading && <p className="sr-only" role="status">Carregando conquistas…</p>}
    <ul className="collectible-grid" aria-label="Conquistas">
      {ready && <NewCollectibleCard label="+ Nova conquista" onCreate={onCreate} />}
      {ready ? feed.items.map((row) => <AchievementCard key={row.id} row={row} busy={busy} onEdit={onEdit} onToggle={onToggle} />) : <CollectibleSkeletons />}
    </ul>
    {ready && feed.items.length === 0 && <p className="collectible-empty">{emptyText}</p>}
    {ready && feed.items.length > 0 && <CollectibleFeedFooter shown={feed.items.length} total={feed.total} page={feed.page} hasMore={feed.hasMore} loadingMore={feed.loadingMore} failed={feed.moreFailed} onLoadMore={feed.loadMore} />}
  </div>;
}

/** Listagem em cartões: busca, coleção em chips e estado, grudados no topo; lotes conforme a página rola. */
export function AchievementsList({ onCreate, onEdit }: { onCreate: () => void; onEdit: (row: AdminAchievement) => void }) {
  const { user } = useCurrentUser();
  const { filters, setFilters, search, setSearch } = useAdminListFilters(`achievements-list:${user?.userId}`);
  const query = listQuery(filters);
  const feed = useAchievementFeed(query);
  const { toggle, busy, feedback } = useAchievementToggle(feed.replace);
  const change = (next: { type?: string; status?: string }) => setFilters((previous) => ({ ...previous, ...next, page: 1 }));
  const emptyText = filters.search ? 'Nenhuma conquista corresponde à busca.' : hasActiveFilter(query) ? 'Nenhuma conquista neste filtro.' : 'Nenhuma conquista cadastrada ainda.';
  const chips = [{ value: '', label: 'Todas' }, ...CATEGORIES.map((value) => ({ value, label: categoryName(value) }))];
  return <>
    {feedback && <AdminFeedback variant={feedback.error ? 'error' : 'success'}>{feedback.text}</AdminFeedback>}
    <section className="collectible-list" aria-busy={feed.loading}>
      <div className="collectible-bar">
        <AppSearchInput label="Buscar conquistas" value={search} placeholder="Buscar conquistas" onChange={(event) => setSearch(event.target.value)} />
        <AppFiltrosCompactos ativos={(query.category ? 1 : 0) + (query.status ? 1 : 0)} onLimpar={() => change({ type: '', status: '' })}>
          <div className="collectible-chips" role="group" aria-label="Filtrar por coleção">
            {chips.map((option) => <button key={option.value || 'all'} type="button" className={cn('collectible-chip', option.value === (query.category ?? '') && 'is-active')} aria-pressed={option.value === (query.category ?? '')} onClick={() => change({ type: option.value })}>{option.label}</button>)}
          </div>
          <AppSelect className="collectible-status-select" aria-label="Estado" value={query.status ?? ''} onChange={(event) => change({ status: event.target.value })}>
            {STATUS_FILTERS.map((option) => <option key={option.value || 'all'} value={option.value}>{option.label}</option>)}
          </AppSelect>
        </AppFiltrosCompactos>
      </div>
      <AchievementGrid feed={feed} busy={busy} emptyText={emptyText} onCreate={onCreate} onEdit={onEdit} onToggle={(entry) => void toggle(entry)} />
    </section>
  </>;
}
