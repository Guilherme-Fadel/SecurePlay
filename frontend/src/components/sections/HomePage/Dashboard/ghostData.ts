import type { AchievementNode } from '@/services/achievements';
import type { JourneyData, RankingData, RankingEntry } from '@/services/dashboard';

/**
 * Dados de exemplo dos fantasmas de carregamento do Início (GhostLoading). Nunca aparecem como
 * texto: só dão aos cards o mesmo formato que eles terão com dados reais de um aluno típico.
 */

const ghostEntry = (position: number): RankingEntry => ({
  rankKey: `ghost-${position}`,
  position,
  name: 'Aluno da turma',
  points: 1000 - position * 100,
  level: 1,
  isCurrentUser: position === 1,
  weeklyChange: 0,
});

export const GHOST_RANKING: RankingData = {
  mode: 'current',
  metric: 'seasonXp',
  selectedSeason: null,
  availableSeasons: [],
  dataCompleteness: 'complete',
  scope: 'company',
  companyAvailable: true,
  company: { id: 0, name: 'Sua escola' },
  totalParticipants: 30,
  top: [1, 2, 3].map(ghostEntry),
  leaderboard: [1, 2, 3, 4, 5].map(ghostEntry),
  currentUser: ghostEntry(1),
  viewerParticipates: true,
  season: { name: 'Temporada', startsAt: '2026-01-01', endsAt: '2026-01-31', status: 'active' },
  weeklyPositionChange: 0,
  weeklyDataAvailable: true,
  summary: { leaderPoints: 900, pointsBehindLeader: 0, pointsToNextPosition: null, percentile: 100 },
};

const ghostNode = (id: number) => ({
  id,
  order: id,
  globalPosition: id,
  title: 'Módulo atual',
  progress: id === 1 ? 100 : id === 2 ? 40 : 0,
  totalAulas: 4,
  completedAulas: id === 1 ? 4 : id === 2 ? 2 : 0,
  hasStarted: id <= 2,
  lastAccessedAt: null,
  artworkUrl: null,
  nextAulaId: null,
  xpTotal: 300,
  xpBonus: 50,
  availability: 'available' as const,
  lastCompletedAulaId: null,
});

export const GHOST_JOURNEY: JourneyData = {
  summary: { totalModules: 4, completedModules: 1, totalLessons: 16, completedLessons: 6, progressPercent: 38 },
  currentModuleId: 2,
  stages: [{
    key: 'ghost',
    title: 'Primeira etapa',
    order: 1,
    theme: 'blue',
    artworkUrl: null,
    nodes: [1, 2, 3, 4].map(ghostNode),
  }],
};

export const GHOST_ACHIEVEMENTS: AchievementNode[] = [1, 2, 3].map((id) => ({
  id,
  slug: `ghost-${id}`,
  name: 'Conquista da trilha',
  description: 'Descrição da conquista.',
  category: 'sentinel',
  rarity: 'common',
  tier: 1,
  icon: 'shield',
  iconName: 'shield',
  artworkUrl: null,
  rewardPrestige: 10,
  prerequisiteSlug: null,
  position: { x: 0, y: 0 },
  progress: 1,
  target: 1,
  progressPercent: 100,
  status: 'unlocked',
  unlockedAt: '2026-01-01',
  secret: false,
}));

export const GHOST_ACHIEVEMENT_SUMMARY = { unlocked: 3, total: 20, progressPercent: 15, prestigeBalance: 30, prestigeEarned: 30, level: 1 };
