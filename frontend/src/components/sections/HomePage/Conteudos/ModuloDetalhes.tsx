import { GhostLoading } from '@/components/shared/GhostLoading';
import type { Modulo, ModuloDetalhes as ModuloComAulas } from '@/services/conteudo';
import { useModulo } from '@/hooks/useModulo';
import { useConteudos } from '@/hooks/useConteudos';
import { useCanonicalLearnPath } from './useCanonicalLearnPath';
import { moduleNumberOf } from './learnMapModel';
import { buildModulePage } from './ModulePageModel';
import { ModuleBackLink, ModulePageHero } from './ModulePageHero';
import { ModulePageChapters } from './ModulePageChapters';
import { ModulePageState } from './ModulePageState';
import '@/styles/module-page.css';

/** Módulo de exemplo do carregamento; usa o que a lista já sabe (título e total de aulas) quando houver. */
function ghostModulo(id: number, known: Modulo | undefined): ModuloComAulas {
  const base: Modulo = {
    id, title: 'Módulo da jornada', description: 'Descrição do módulo.', thumbnail: null, artworkUrl: null, type: 'misto', category: '',
    difficulty: 'iniciante', xp_total: 300, xp_bonus: 50, order: id, totalAulas: 4, completedAulas: 0, progress: 0, hasStarted: false,
    lastAccessedAt: null, nextAulaId: null,
  };
  const modulo = { ...base, ...known, completedAulas: 0, progress: 0, hasStarted: false };
  const total = Math.max(1, modulo.totalAulas);
  return {
    ...modulo,
    totalAulas: total,
    aulas: Array.from({ length: total }, (_, index) => ({
      id: -(index + 1), title: 'Aula do módulo', description: null, type: 'texto' as const, duration: 5, xp: 20, order: index + 1, section_name: null,
      status: 'unlocked' as const, page_count: 4, progress_percent: 0, last_video_second: 0, last_page: 0, last_accessed_at: null,
    })),
  };
}

interface ModuloDetalhesProps { moduloId: number; onBack: () => void; onSelectAula: (aulaId: number) => void; }

/** Página do módulo no Aprender: voltar aos módulos, card do módulo e capítulos em abas com as aulas. */
export function ModuloDetalhes({ moduloId, onBack, onSelectAula }: ModuloDetalhesProps) {
  const { modulo, loading, error, errorKind, refetch } = useModulo(moduloId);
  // Lista em cache compartilhada com o Aprender: dá o "Módulo N" sem depender de `order`.
  const { modulos } = useConteudos();
  // Antes dos retornos antecipados: a URL ganha o texto do módulo quando ele carrega.
  useCanonicalLearnPath(modulo);

  if (loading) {
    // A própria página em silhueta. Com o módulo já na lista do Aprender, o fantasma tem o mesmo número de aulas.
    const ghost = ghostModulo(moduloId, modulos?.find((item) => item.id === moduloId));
    const ghostPage = buildModulePage(ghost);
    return (
      <div className="module-v">
        <ModuleBackLink onBack={onBack} />
        <GhostLoading label="Carregando o módulo">
          <ModulePageHero modulo={ghost} page={ghostPage} number={moduleNumberOf(modulos, moduloId)} onSelectAula={() => {}} />
          <ModulePageChapters moduloId={moduloId} page={ghostPage} onSelectAula={() => {}} />
        </GhostLoading>
      </div>
    );
  }

  if (error || !modulo) return (
    <div className="module-v">
      <ModuleBackLink onBack={onBack} />
      <ModulePageState
        kind={errorKind === 'denied' || errorKind === 'missing' ? errorKind : 'failed'}
        message={error}
        onBack={onBack}
        onRetry={() => { void refetch(); }}
      />
    </div>
  );

  const page = buildModulePage(modulo);
  return (
    <div className="module-v">
      <ModuleBackLink onBack={onBack} />
      <ModulePageHero modulo={modulo} page={page} number={moduleNumberOf(modulos, modulo.id)} onSelectAula={onSelectAula} />
      {page.total > 0
        ? <ModulePageChapters key={modulo.id} moduloId={modulo.id} page={page} onSelectAula={onSelectAula} />
        : <ModulePageState kind="empty" onBack={onBack} />}
    </div>
  );
}
