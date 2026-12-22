import { useCallback, useEffect, useRef, useState } from 'react';
import { listAdminAchievements, type AchievementPage, type AdminAchievement } from '@/services/adminAchievements';
import { FEED_PAGE_SIZE, type AchievementQuery } from './adminAchievementsModel';

interface Feed { items: AdminAchievement[]; page: number; total: number; totalPages: number }
interface FeedState { key: string; feed: Feed; first: 'loading' | 'ready' | 'error'; more: 'idle' | 'loading' | 'error' }

const emptyFeed: Feed = { items: [], page: 0, total: 0, totalPages: 0 };

/** Acrescenta um lote sem repetir `id`; o lote 1 sempre recomeça. */
function append(feed: Feed, batch: AchievementPage): Feed {
  const base = batch.page <= 1 ? [] : feed.items;
  const seen = new Set(base.map((row) => row.id));
  const fresh = batch.items.filter((row) => !seen.has(row.id) && seen.add(row.id));
  return { items: [...base, ...fresh], page: batch.page, total: batch.total, totalPages: batch.totalPages };
}

const hasMore = (feed: Feed) => feed.page >= 1 && feed.page < feed.totalPages;

/**
 * Listagem em lotes, como a dos colecionáveis: um pedido por vez, recomeço quando busca/coleção/estado mudam e
 * descarte de respostas antigas (geração). `replace` troca um cartão no lugar depois de ativar ou desativar.
 */
export function useAchievementFeed(query: AchievementQuery) {
  const key = JSON.stringify([query.search ?? '', query.category ?? '', query.status ?? '']);
  const [state, setState] = useState<FeedState>({ key, feed: emptyFeed, first: 'loading', more: 'idle' });
  const generation = useRef(0);
  const started = useRef<string | null>(null);
  const busy = useRef(false);
  const latest = useRef({ query, state });
  latest.current = { query, state };

  const fetchPage = (page: number) => listAdminAchievements({ ...latest.current.query, page, pageSize: FEED_PAGE_SIZE });

  const start = useCallback(() => {
    const id = ++generation.current;
    busy.current = true;
    setState({ key, feed: emptyFeed, first: 'loading', more: 'idle' });
    fetchPage(1).then(
      (batch) => { if (id === generation.current) { busy.current = false; setState({ key, feed: append(emptyFeed, batch), first: 'ready', more: 'idle' }); } },
      () => { if (id === generation.current) { busy.current = false; setState({ key, feed: emptyFeed, first: 'error', more: 'idle' }); } },
    );
  }, [key]);

  // `started` evita o pedido duplicado do StrictMode.
  useEffect(() => {
    if (started.current === key) return;
    started.current = key;
    start();
  }, [key, start]);

  const loadMore = useCallback(() => {
    const current = latest.current.state;
    if (busy.current || current.key !== key || current.first !== 'ready' || !hasMore(current.feed)) return;
    const id = generation.current;
    busy.current = true;
    setState((previous) => ({ ...previous, more: 'loading' }));
    fetchPage(current.feed.page + 1).then(
      (batch) => { if (id === generation.current) { busy.current = false; setState((previous) => ({ ...previous, feed: append(previous.feed, batch), more: 'idle' })); } },
      () => { if (id === generation.current) { busy.current = false; setState((previous) => ({ ...previous, more: 'error' })); } },
    );
  }, [key]);

  const replace = useCallback((row: AdminAchievement) => setState((previous) => ({ ...previous, feed: { ...previous.feed, items: previous.feed.items.map((entry) => (entry.id === row.id ? row : entry)) } })), []);

  const stale = state.key !== key;
  const feed = stale ? emptyFeed : state.feed;
  return {
    items: feed.items,
    total: feed.total,
    page: feed.page,
    hasMore: !stale && hasMore(feed),
    loading: stale || state.first === 'loading',
    failed: !stale && state.first === 'error',
    loadingMore: !stale && state.more === 'loading',
    moreFailed: !stale && state.more === 'error',
    loadMore,
    retry: start,
    replace,
  };
}
