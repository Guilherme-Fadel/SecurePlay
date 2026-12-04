import type { LockReason } from '@/components/sections/HomePage/Conteudos/lockCopy';
import type { CharacterColor } from '@/components/shared/Character/characterColor';
import { api } from '@/services/api';

export interface DashboardStats {
  totalPoints: number;
  completedChallenges: number;
  totalActiveChallenges: number;
  globalRanking: number | null;
  totalUsers: number | null;
  xpToday: number;
  xpToNextLevel: number;
  level: number;
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const response = await api.get('/dashboard/stats');
  return response.data;
}

export interface DashboardDailyChallenge {
  id: number;
  title: string;
  description: string;
  difficulty: 'iniciante' | 'intermediario' | 'avancado';
  duration: number;
  points: number;
  active: boolean;
  image?: string | null;
}

export async function getDashboardDailyChallenge(): Promise<DashboardDailyChallenge> {
  const response = await api.get('/challenges/daily');
  return response.data;
}

export interface WeeklyStreak {
  checkedDays: boolean[];
  todayIndex: number;
  streak: number;
  checkedToday: boolean;
}

export async function getWeeklyStreak(): Promise<WeeklyStreak> {
  const response = await api.get('/dashboard/streak');
  return response.data;
}

/** Peça equipada do personagem; o backend só envia o necessário para desenhar. */
export interface LookPiece {
  visualValue: string;
  artUrl: string | null;
  color: string | null;
  adjust: { x: number; y: number; scale: number };
  layer: 'back' | 'front';
}

export interface CharacterLook {
  /** Cor base do corpo escolhida pelo aluno; não é encaixe. */
  bodyColor?: CharacterColor;
  skin?: LookPiece;
  head?: LookPiece;
  face?: LookPiece;
  neck?: LookPiece;
  effect?: LookPiece;
  background?: LookPiece;
  card?: LookPiece;
}

export interface RankingEntry {
  /** Chave opaca do aluno no ranking (o id interno não é exposto). */
  rankKey: string;
  position: number;
  name: string;
  points: number;
  level: number;
  companyName?: string | null;
  isCurrentUser?: boolean;
  weeklyChange?: number | null;
  /** Visual equipado do aluno; `{}` quando não há nada equipado. */
  look?: CharacterLook;
  /** Só com `category`/`unit`: métrica da categoria pedida, no período. */
  value?: number;
  /** Só com `category`/`unit`: as três métricas do mesmo período. */
  stats?: RankingStats;
}

export type RankingCategory = 'xp' | 'streak' | 'challenges';
export type RankingUnit = 'students' | 'turmas';

export interface RankingStats {
  xp: number;
  streak: number;
  challenges: number;
}

/** Entrada de turma (`unit=turmas`): só agregados, nenhum dado de aluno. `value` e `stats` são SOMAS dos alunos participantes. */
export interface RankingTurmaEntry {
  rankKey: string;
  /** `null` na turma do aluno quando a soma é 0 (fora do placar). */
  position: number | null;
  name: string;
  /** Só no escopo global; `null` no da escola. */
  companyName: string | null;
  studentCount: number;
  value: number;
  stats: RankingStats;
  mine: boolean;
}

export type RankingMode = 'current' | 'season' | 'total';

export interface RankingSeasonOption {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  status: 'active' | 'closed';
  completeness: 'complete' | 'partial' | 'unavailable';
}

export interface RankingData {
  /** Só quando a requisição enviou `category`/`unit`. */
  category?: RankingCategory;
  unit?: RankingUnit;
  mode: RankingMode;
  metric: 'seasonXp' | 'totalXp';
  selectedSeason: string | null;
  availableSeasons: RankingSeasonOption[];
  dataCompleteness: 'complete' | 'partial' | 'unavailable';
  scope: 'global' | 'company';
  companyAvailable: boolean;
  company: { id: number; name: string } | null;
  totalParticipants: number;
  top: RankingEntry[];
  leaderboard: RankingEntry[];
  currentUser: RankingEntry | null;
  viewerParticipates: boolean;
  season?: { name: string; startsAt: string; endsAt: string; status: 'upcoming' | 'active' | 'closed' } | null;
  weeklyPositionChange?: number | null;
  weeklyDataAvailable?: boolean;
  weeklyHighlights?: Array<{
    kind: 'streak' | 'xp' | 'challenges';
    label: string;
    user: RankingEntry;
    value: number;
    unit: string;
  }>;
  summary: {
    leaderPoints: number;
    pointsBehindLeader: number | null;
    pointsToNextPosition: number | null;
    percentile: number | null;
  };
}

export async function getDashboardRanking(
  scope: 'global' | 'company' = 'global',
  companyId?: number,
  mode: RankingMode = 'current',
  season?: string,
  view: { category?: RankingCategory; unit?: RankingUnit } = {},
): Promise<RankingData> {
  const response = await api.get('/dashboard/ranking', { params: {
    scope,
    ...(companyId ? { companyId } : {}),
    ...(mode !== 'current' ? { mode } : {}),
    ...(mode === 'season' && season ? { season } : {}),
    ...(view.category ? { category: view.category } : {}),
    ...(view.unit ? { unit: view.unit } : {}),
  } });
  return response.data;
}

/** Ranking por turmas: `leaderboard`, `top` e `currentUser` vêm como `RankingTurmaEntry`. */
export type RankingTurmasData = Omit<RankingData, 'top' | 'leaderboard' | 'currentUser'> & {
  unit: 'turmas';
  top: RankingTurmaEntry[];
  leaderboard: RankingTurmaEntry[];
  currentUser: RankingTurmaEntry | null;
};

export interface JourneyNodeData {
  id: number;
  order: number;
  globalPosition: number;
  title: string;
  progress: number;
  totalAulas: number;
  completedAulas: number;
  hasStarted: boolean;
  lastAccessedAt: string | null;
  artworkUrl: string | null;
  /** Arte escolhida no admin (`galeria:` ou chave enviada); ausente em API antiga. */
  thumbnail?: string | null;
  nextAulaId: number | null;
  xpTotal: number;
  xpBonus: number;
  availability: 'available' | 'locked';
  /** Campos da jornada da turma (opcionais para respostas antigas). */
  outsideJourney?: boolean;
  nextLessonLockReason?: LockReason | null;
  nextLessonOpensAt?: string | null;
  lastCompletedAulaId?: number | null;
}

export interface JourneyStageData {
  key: string;
  title: string;
  order: number;
  theme: string;
  artworkUrl: string | null;
  nodes: JourneyNodeData[];
}

export interface JourneyData {
  summary: {
    totalModules: number;
    completedModules: number;
    totalLessons: number;
    completedLessons: number;
    progressPercent: number;
  };
  currentModuleId: number | null;
  stages: JourneyStageData[];
}

export async function getDashboardJourney(): Promise<JourneyData> {
  const response = await api.get('/dashboard/journey');
  return response.data;
}
