import { collectionMeta, RARITY_LABELS } from '@/components/sections/HomePage/Awards/albumModel';
import type { AchievementCategory, AchievementNode, AchievementRarity } from '@/services/achievements';
import type { AchievementInput, AchievementRequirement, AdminAchievement } from '@/services/adminAchievements';
import { slugify } from '@/components/admin/collectibles/adminCollectiblesForm';

/** Regras puras do editor de conquistas do console. Os limites espelham `achievement-editor-rules.ts`; o backend confere de novo. */

export const TITLE_MIN = 3;
export const TITLE_MAX = 80;
export const DESCRIPTION_MIN = 5;
export const DESCRIPTION_MAX = 300;
export const REWARD_MAX = 20;
export const TIER_MAX = 10;
export const ORDER_MAX = 100_000;
export const SLUG_MAX = 80;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const CATEGORIES: readonly AchievementCategory[] = ['sentinel', 'specialist', 'investigator', 'consistency', 'elite'];
export const RARITIES: readonly AchievementRarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

export const categoryName = (category: AchievementCategory): string => collectionMeta(category).label;
export const rarityName = (rarity: AchievementRarity): string => RARITY_LABELS[rarity] ?? rarity;

/** Ícone reserva de cada coleção (o mesmo que o backend grava ao criar). */
export const CATEGORY_ICON: Record<AchievementCategory, string> = {
  sentinel: 'shield-check',
  specialist: 'book-open-check',
  investigator: 'search',
  consistency: 'flame',
  elite: 'trophy',
};

const count = (value: number, one: string, many: string) => `${value.toLocaleString('pt-BR')} ${value === 1 ? one : many}`;

/** Metas que a trilha já mede, na ordem do formulário, com o limite seguro e a frase da regra. */
export const REQUIREMENTS: ReadonlyArray<{ value: AchievementRequirement; label: string; unit: string; max: number; text: (value: number) => string }> = [
  { value: 'lessons_completed', label: 'Aulas concluídas', unit: 'aulas', max: 10_000, text: (n) => `Concluir ${count(n, 'aula', 'aulas')}` },
  { value: 'challenges_completed', label: 'Desafios de segurança concluídos', unit: 'desafios', max: 10_000, text: (n) => `Concluir ${count(n, 'desafio de segurança', 'desafios de segurança')}` },
  { value: 'arcade_plays', label: 'Partidas nos Jogos', unit: 'partidas', max: 100_000, text: (n) => `Jogar ${count(n, 'partida', 'partidas')} nos Jogos` },
  { value: 'perfect_arcade_runs', label: 'Partidas perfeitas nos Jogos', unit: 'partidas', max: 100_000, text: (n) => `Fazer ${count(n, 'partida perfeita', 'partidas perfeitas')} nos Jogos` },
  { value: 'streak', label: 'Dias seguidos de acesso', unit: 'dias', max: 3650, text: (n) => `Manter ${count(n, 'dia seguido', 'dias seguidos')} de acesso` },
  { value: 'level', label: 'Nível alcançado', unit: 'nível', max: 1000, text: (n) => `Alcançar o nível ${n.toLocaleString('pt-BR')}` },
  { value: 'total_xp', label: 'XP acumulado', unit: 'XP', max: 1_000_000, text: (n) => `Acumular ${n.toLocaleString('pt-BR')} XP` },
];

export const requirementSpec = (type: AchievementRequirement) => REQUIREMENTS.find((entry) => entry.value === type) ?? REQUIREMENTS[0];

/** Frase da regra em linguagem clara; sem meta válida, só o nome da métrica. */
export function ruleSentence(type: AchievementRequirement, value: string, prerequisiteName?: string | null): string {
  const spec = requirementSpec(type);
  const amount = Number(value);
  const base = value && Number.isInteger(amount) && amount >= 1 ? spec.text(amount) : spec.label;
  return prerequisiteName ? `${base}, depois de ganhar “${prerequisiteName}”` : base;
}

export interface AchievementForm {
  name: string;
  slug: string;
  slugEdited: boolean;
  description: string;
  category: AchievementCategory;
  rarity: AchievementRarity;
  tier: string;
  orderIndex: string;
  secret: boolean;
  requirementType: AchievementRequirement;
  requirementValue: string;
  prerequisiteSlug: string;
  rewardPrestige: string;
  /** `galeria:<nome>`, arte enviada (`s3://…`), valor antigo ou null. */
  art: string | null;
  /** URL de prévia da arte enviada. */
  artUrl: string | null;
}

export type FormErrors = Partial<Record<keyof AchievementForm, string>>;

export const emptyForm = (orderIndex = ''): AchievementForm => ({
  name: '', slug: '', slugEdited: false, description: '', category: 'specialist', rarity: 'common', tier: '1', orderIndex,
  secret: false, requirementType: 'lessons_completed', requirementValue: '1', prerequisiteSlug: '', rewardPrestige: '1', art: null, artUrl: null,
});

export function formOf(row: AdminAchievement): AchievementForm {
  return {
    name: row.name, slug: row.slug, slugEdited: true, description: row.description, category: row.category, rarity: row.rarity,
    tier: String(row.tier), orderIndex: String(row.orderIndex), secret: row.secret, requirementType: row.requirementType,
    requirementValue: String(row.requirementValue), prerequisiteSlug: row.prerequisiteSlug ?? '', rewardPrestige: String(row.rewardPrestige),
    art: row.art, artUrl: row.artUrl,
  };
}

/** Campos que contam para "alterações não salvas" (a URL de prévia muda a cada assinatura). */
export function sameForm(a: AchievementForm, b: AchievementForm): boolean {
  const { artUrl: _a, slugEdited: _b, ...left } = a;
  const { artUrl: _c, slugEdited: _d, ...right } = b;
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Muda o nome e, enquanto o slug não foi editado à mão (e não está salvo), sugere o slug. */
export function withName(form: AchievementForm, name: string, slugLocked: boolean): AchievementForm {
  return { ...form, name, ...(form.slugEdited || slugLocked ? {} : { slug: slugify(name, SLUG_MAX) }) };
}

const textLength = (value: string) => value.replace(/\s+/g, ' ').trim().length;
const MARKUP = /<[^>]*>|&[#a-z0-9]+;/i;

function intIn(value: string, min: number, max: number): boolean {
  if (!/^\d+$/.test(value)) return false;
  const amount = Number(value);
  return amount >= min && amount <= max;
}

export function validateForm(form: AchievementForm): FormErrors {
  const errors: FormErrors = {};
  const title = textLength(form.name);
  if (title < TITLE_MIN || title > TITLE_MAX) errors.name = `Use de ${TITLE_MIN} a ${TITLE_MAX} caracteres.`;
  else if (MARKUP.test(form.name)) errors.name = 'Use texto simples, sem marcação.';
  if (!SLUG_PATTERN.test(form.slug)) errors.slug = 'Use letras minúsculas, números e hífens.';
  const description = textLength(form.description);
  if (description < DESCRIPTION_MIN || description > DESCRIPTION_MAX) errors.description = `Use de ${DESCRIPTION_MIN} a ${DESCRIPTION_MAX} caracteres.`;
  else if (MARKUP.test(form.description)) errors.description = 'Use texto simples, sem marcação.';
  const spec = requirementSpec(form.requirementType);
  if (!intIn(form.requirementValue, 1, spec.max)) errors.requirementValue = `Use um número de 1 a ${spec.max.toLocaleString('pt-BR')}.`;
  if (!intIn(form.rewardPrestige, 0, REWARD_MAX)) errors.rewardPrestige = `Use de 0 a ${REWARD_MAX} chaves.`;
  if (!intIn(form.tier, 1, TIER_MAX)) errors.tier = `Use de 1 a ${TIER_MAX}.`;
  if (!intIn(form.orderIndex, 0, ORDER_MAX)) errors.orderIndex = `Use de 0 a ${ORDER_MAX.toLocaleString('pt-BR')}.`;
  return errors;
}

/** Erros de campos que mudaram desde a validação somem (o restante continua). */
export function pruneErrors(errors: FormErrors, before: AchievementForm, after: AchievementForm): FormErrors {
  return Object.fromEntries(Object.entries(errors).filter(([key]) => before[key as keyof AchievementForm] === after[key as keyof AchievementForm])) as FormErrors;
}

export const hasErrors = (errors: FormErrors): boolean => Object.keys(errors).length > 0;

export function buildBody(form: AchievementForm): AchievementInput {
  return {
    name: form.name.trim(),
    slug: form.slug,
    description: form.description.trim(),
    category: form.category,
    rarity: form.rarity,
    requirementType: form.requirementType,
    requirementValue: Number(form.requirementValue),
    prerequisiteSlug: form.prerequisiteSlug || null,
    rewardPrestige: Number(form.rewardPrestige),
    tier: Number(form.tier),
    orderIndex: Number(form.orderIndex),
    secret: form.secret,
    art: form.art,
  };
}

/** Arte como a trilha do aluno a recebe: galeria pelo nome, enviada pela URL assinada, outras pela arte padrão do slug. */
export function previewArtwork(form: Pick<AchievementForm, 'art' | 'artUrl'>): string | null {
  if (form.art?.startsWith('galeria:')) return form.art;
  return form.art?.startsWith('s3://') ? form.artUrl : null;
}

/** Figurinha montada com o formulário, nos estados que o aluno vê no álbum. */
export function previewNode(form: AchievementForm, icon: string, status: 'unlocked' | 'in_progress'): AchievementNode {
  const target = Number(form.requirementValue) || 1;
  const progress = status === 'unlocked' ? target : Math.floor(target / 2);
  return {
    id: 0, slug: form.slug, name: form.name.trim() || 'Título da conquista', description: form.description.trim() || 'Descrição da conquista.',
    category: form.category, rarity: form.rarity, tier: Number(form.tier) || 1, icon, iconName: icon, artworkUrl: previewArtwork(form),
    rewardPrestige: Number(form.rewardPrestige) || 0, prerequisiteSlug: form.prerequisiteSlug || null, position: { x: 0, y: 0 },
    progress, target, progressPercent: Math.round((progress / target) * 100), status, unlockedAt: null, secret: form.secret,
  };
}

/** Listagem: lotes de 24 como os colecionáveis; filtros desconhecidos ficam de fora. */
export const FEED_PAGE_SIZE = 24;

export const STATUS_FILTERS: ReadonlyArray<{ value: '' | 'active' | 'inactive'; label: string }> = [
  { value: '', label: 'Todos os estados' },
  { value: 'active', label: 'Ativas' },
  { value: 'inactive', label: 'Inativas' },
];

export interface AchievementQuery { search?: string; category?: AchievementCategory; status?: 'active' | 'inactive' }

export function listQuery(filters: { search?: string; type?: string; status?: string }): AchievementQuery {
  const search = typeof filters.search === 'string' ? filters.search.trim().slice(0, 100) : '';
  const category = CATEGORIES.find((entry) => entry === filters.type);
  const status = filters.status === 'active' || filters.status === 'inactive' ? filters.status : undefined;
  return { ...(search ? { search } : {}), ...(category ? { category } : {}), ...(status ? { status } : {}) };
}

export const hasActiveFilter = (query: AchievementQuery): boolean => Boolean(query.search || query.category || query.status);

/** Estado de navegação que mantém o formulário aberto (e o registro) no histórico. */
export interface OpenAchievementForm { record?: AdminAchievement }
export const formNavigationState = (open: OpenAchievementForm) => ({ achievementForm: open });

export function openFormOf(state: unknown): OpenAchievementForm | null {
  const open = typeof state === 'object' && state !== null ? (state as { achievementForm?: OpenAchievementForm }).achievementForm : undefined;
  return open && typeof open === 'object' ? open : null;
}

export function previewCountText(count: number, capped: boolean): string {
  if (capped) return `Mais de ${count.toLocaleString('pt-BR')} alunos atenderiam esta regra hoje.`;
  if (count === 0) return 'Nenhum aluno atenderia esta regra hoje.';
  return `${count.toLocaleString('pt-BR')} ${count === 1 ? 'aluno atenderia' : 'alunos atenderiam'} esta regra hoje.`;
}
