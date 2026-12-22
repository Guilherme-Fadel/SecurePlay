import { api } from './api';
import type { AchievementCategory, AchievementRarity } from './achievements';

/** Tipos espelhando o editor de conquistas do backend (`achievement-admin-views.ts`, `dto/achievement-admin.dto.ts`). Só `platform_admin`. */

export type AchievementRequirement =
  | 'lessons_completed' | 'challenges_completed' | 'arcade_plays' | 'perfect_arcade_runs' | 'streak' | 'level' | 'total_xp';

export interface AdminAchievement {
  id: number;
  slug: string;
  name: string;
  description: string;
  category: AchievementCategory;
  rarity: AchievementRarity;
  tier: number;
  icon: string;
  /** Valor gravado: `galeria:<nome>`, arte enviada (`s3://…`), valor antigo ou null. */
  art: string | null;
  /** URL assinada da arte enviada; null nos demais casos. */
  artUrl: string | null;
  requirementType: AchievementRequirement;
  requirementValue: number;
  prerequisiteSlug: string | null;
  rewardPrestige: number;
  orderIndex: number;
  secret: boolean;
  active: boolean;
  /** Frase da regra pronta ("Concluir 10 aulas"). */
  ruleText: string;
  /** Quantos alunos já ganharam: com 1 ou mais não dá para excluir. */
  unlockedCount: number;
}

export interface AchievementOption { id: number; slug: string; name: string; active: boolean; orderIndex: number; tier: number }

export interface AchievementPage { items: AdminAchievement[]; page: number; pageSize: number; total: number; totalPages: number }

export interface AchievementListParams {
  page: number;
  pageSize: number;
  search?: string;
  category?: AchievementCategory;
  status?: 'active' | 'inactive';
}

/** Corpo do POST/PATCH (`AchievementInputDto`). O PATCH exige o corpo completo; o slug não muda. */
export interface AchievementInput {
  name: string;
  slug: string;
  description: string;
  category: AchievementCategory;
  rarity: AchievementRarity;
  requirementType: AchievementRequirement;
  requirementValue: number;
  prerequisiteSlug: string | null;
  rewardPrestige: number;
  tier: number;
  orderIndex: number;
  secret: boolean;
  art: string | null;
}

export interface AchievementPreviewInput { requirementType: AchievementRequirement; requirementValue: number; prerequisiteSlug: string | null }

export type AchievementPreviewResult =
  | { available: true; count: number; capped: boolean; computedAt: string }
  | { available: false; reason: 'timeout' | 'error' };

const BASE = '/admin/achievements';

export async function listAdminAchievements(params: AchievementListParams): Promise<AchievementPage> {
  return (await api.get(BASE, { params })).data;
}

export async function listAchievementOptions(): Promise<AchievementOption[]> {
  return (await api.get(`${BASE}/options`)).data;
}

/** Contagem agregada (sem nomes) de quem atenderia a regra hoje; o backend guarda em cache por 1 minuto. */
export async function previewAchievementRule(input: AchievementPreviewInput, signal?: AbortSignal): Promise<AchievementPreviewResult> {
  return (await api.post(`${BASE}/preview`, input, { signal })).data;
}

/** Nasce inativa (rascunho). */
export async function createAdminAchievement(input: AchievementInput): Promise<AdminAchievement> {
  return (await api.post(BASE, input)).data;
}

export async function updateAdminAchievement(id: number, input: AchievementInput): Promise<AdminAchievement> {
  return (await api.patch(`${BASE}/${id}`, input)).data;
}

/** O backend recusa publicar com a conquista anterior ainda inativa. */
export async function publishAdminAchievement(id: number): Promise<AdminAchievement> {
  return (await api.post(`${BASE}/${id}/publish`)).data;
}

/** Desativar esconde de quem não ganhou; quem já ganhou continua vendo. */
export async function archiveAdminAchievement(id: number): Promise<AdminAchievement> {
  return (await api.post(`${BASE}/${id}/archive`)).data;
}

/** Exclusão definitiva: o backend recusa (409) quando algum aluno já ganhou ou algo depende dela. */
export async function deleteAdminAchievement(id: number): Promise<void> {
  await api.delete(`${BASE}/${id}`);
}
