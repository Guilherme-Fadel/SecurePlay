import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { GhostLoading } from '@/components/shared/GhostLoading';
import { PageTransition } from '@/components/shared/PageTransition';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useDashboardJourney, useDashboardStats, useWeeklyStreak } from '@/hooks/useDashboard';
import { useSectionContext, type ContentTarget } from '@/contexts/SectionContext';
import type { CurrentUser } from '@/services/me';
import { useCompanyFeatures } from '@/hooks/useCompanyFeatures';
import { HomeHero } from './HomeHero';
import { HomeLevelWeek } from './HomeLevelWeek';
import { HomeJourney } from './HomeJourney';
import { HomeRanking } from './HomeRanking';
import { HomeAchievements } from './HomeAchievements';
import { HomeMissaoCarrossel } from './HomeMissaoCarrossel';
import { HomeNovidades } from './HomeNovidades';
import { buildHomeJourney, type HomeJourneyNode } from './homeJourneyModel';
import { GHOST_JOURNEY } from './ghostData';
import { bloqueioDaTurma } from '../Conteudos/lockCopy';
import '@/styles/home-start.css';

/** Gestão vê os mesmos cards do aluno (pedido do usuário); só muda a saudação. */
const MANAGEMENT_ROLES = new Set(['admin', 'coordinator', 'platform_admin', 'support', 'teacher']);

/** Aula em andamento abre direto; módulo novo ou completo abre o livro do módulo. */
function contentTargetOf(node: HomeJourneyNode): ContentTarget {
  // Próxima aula fechada pela turma abre o módulo, não a aula bloqueada.
  const resume = !!node.nextAulaId && !bloqueioDaTurma(node.nextLessonLockReason) && (node.hasStarted || node.completedAulas > 0) && node.state !== 'done';
  return resume && node.nextAulaId ? { moduloId: node.id, aulaId: node.nextAulaId } : { moduloId: node.id };
}

function MaybeGhost({ on, label, children }: { on: boolean; label: string; children: ReactNode }) {
  return on ? <GhostLoading label={label}>{children}</GhostLoading> : <>{children}</>;
}

function greetingFor(user: CurrentUser | null, management: boolean): string {
  const name = user?.nickname || user?.name?.split(' ')[0] || '';
  return `${management ? 'Olá' : 'Oi'}${name ? `, ${name}` : ''}!`;
}

function gridClass(ranking: boolean, achievements: boolean): string {
  return ['home-v-grid', ranking ? '' : 'is-without-ranking', achievements ? '' : 'is-without-achievements']
    .filter(Boolean)
    .join(' ');
}

export function Dashboard() {
  const features = useCompanyFeatures();
  const { user, loading: userLoading } = useCurrentUser();
  const management = MANAGEMENT_ROLES.has(user?.role ?? '');
  const { stats, loading: statsLoading } = useDashboardStats();
  const { streak } = useWeeklyStreak();
  const { journey, loading: journeyLoading, error: journeyError, refetch } = useDashboardJourney();
  const { setLoading, registerBootstrap, navigateToSection, navigateToContent } = useSectionContext();

  useEffect(() => registerBootstrap('dashboard'), [registerBootstrap]);
  useEffect(() => {
    setLoading('dashboard', userLoading || statsLoading);
    return () => setLoading('dashboard', false);
  }, [userLoading, statsLoading, setLoading]);

  // Primeira carga: o card principal e o mapa aparecem em silhueta, no formato de uma jornada típica.
  const ghost = journeyLoading && !journey;
  const home = useMemo(() => buildHomeJourney(ghost ? GHOST_JOURNEY : journey), [ghost, journey]);
  const summary = (ghost ? GHOST_JOURNEY : journey)?.summary ?? null;

  const openNode = (node: HomeJourneyNode) => navigateToContent(contentTargetOf(node));
  const continueTrail = () => {
    if (home.current && home.current.state !== 'done') openNode(home.current);
    else navigateToSection('conteudos');
  };

  const [novidadesAbertas, setNovidadesAbertas] = useState(false);
  const openAula = (moduloId: number, aulaId: number) => navigateToContent({ moduloId, aulaId });
  const openJogos = () => navigateToSection('desafios');

  const greeting = greetingFor(user, management);
  const layout = gridClass(features.ranking, features.achievements);

  return (
    <PageTransition>
      <div className="home-v">
        <h1 className="hv-sr">{greeting} Este é o seu início.</h1>
        <HomeNovidades onOpenAula={openAula} onOpenJogos={openJogos} onAbertoChange={setNovidadesAbertas} />
        <div className={layout}>
          <MaybeGhost on={ghost} label="Carregando sua jornada">
          <HomeHero
            journey={home}
            summary={summary}
            loading={journeyLoading && !ghost}
            error={!!journeyError}
            onRetry={refetch}
            onContinue={openNode}
            onReview={(node) => navigateToContent(node.lastCompletedAulaId ? { moduloId: node.id, aulaId: node.lastCompletedAulaId } : { moduloId: node.id })}
            onPlay={features.games.length > 0 ? () => navigateToSection('desafios') : undefined}
            onOpenLearn={() => navigateToSection('conteudos')}
          />
          </MaybeGhost>
          <HomeLevelWeek stats={stats} streak={streak} />
          <HomeMissaoCarrossel onOpenAula={openAula} onOpenJogos={openJogos} pausado={novidadesAbertas} />
          <MaybeGhost on={ghost} label="Carregando o mapa da jornada">
          <HomeJourney
            journey={home}
            summary={summary}
            loading={journeyLoading && !ghost}
            error={!!journeyError}
            onRetry={refetch}
            onOpenNode={openNode}
          />
          </MaybeGhost>
          {features.ranking && (
            <HomeRanking
              onContinue={continueTrail}
              onPractice={() => navigateToSection('desafios')}
              onOpenRanking={() => navigateToSection('ranking')}
              showPractice={features.games.length > 0}
            />
          )}
          {features.achievements && <HomeAchievements onOpen={() => navigateToSection('conquistas')} />}
        </div>
      </div>
    </PageTransition>
  );
}
