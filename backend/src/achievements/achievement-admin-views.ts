import { EntityManager, In } from 'typeorm';
import { Achievement } from './entities/achievement.entity';
import { UsuarioAchievement } from './entities/usuario-achievement.entity';
import { ruleText } from './achievement-editor-rules';

export interface AchievementAdminView {
  id: number;
  slug: string;
  name: string;
  description: string;
  category: Achievement['category'];
  rarity: Achievement['rarity'];
  tier: number;
  icon: string;
  /** Valor gravado: `galeria:<nome>`, arte enviada, valor antigo ou null. */
  art: string | null;
  /** URL assinada da arte enviada; null nos demais casos (o frontend resolve a galeria). */
  artUrl: string | null;
  requirementType: Achievement['requirement_type'];
  requirementValue: number;
  prerequisiteSlug: string | null;
  rewardPrestige: number;
  orderIndex: number;
  secret: boolean;
  active: boolean;
  ruleText: string;
  /** Quantos alunos já ganharam (trava a exclusão). */
  unlockedCount: number;
}

export type ArtUrlResolver = (art: string | null) => Promise<string | null>;

function toView(
  achievement: Achievement,
  unlockedCount: number,
  prerequisiteName: string | null,
  artUrl: string | null,
): AchievementAdminView {
  return {
    id: achievement.id,
    slug: achievement.slug,
    name: achievement.name,
    description: achievement.description,
    category: achievement.category,
    rarity: achievement.rarity,
    tier: achievement.tier,
    icon: achievement.icon,
    art: achievement.image_url,
    artUrl,
    requirementType: achievement.requirement_type,
    requirementValue: achievement.requirement_value,
    prerequisiteSlug: achievement.prerequisite_slug,
    rewardPrestige: achievement.reward_prestige,
    orderIndex: achievement.order_index,
    secret: achievement.secret,
    active: achievement.active,
    ruleText: ruleText(
      achievement.requirement_type,
      achievement.requirement_value,
      prerequisiteName,
    ),
    unlockedCount,
  };
}

/** Quantos alunos ganharam cada conquista, numa consulta agregada só. */
async function unlockedCounts(
  manager: EntityManager,
  ids: number[],
): Promise<Map<number, number>> {
  if (ids.length === 0) return new Map();
  const rows: Array<{ id: number | string; total: number | string }> =
    await manager
      .getRepository(UsuarioAchievement)
      .createQueryBuilder('ua')
      .select('ua.achievement_id', 'id')
      .addSelect('COUNT(*)', 'total')
      .where('ua.achievement_id IN (:...ids)', { ids })
      .andWhere('ua.unlocked = :unlocked', { unlocked: true })
      .groupBy('ua.achievement_id')
      .getRawMany();
  return new Map(rows.map((row) => [Number(row.id), Number(row.total)]));
}

/** Formato do console, com a frase da regra, quem já ganhou e a arte enviada assinada. */
export async function toAdminViews(
  manager: EntityManager,
  rows: Achievement[],
  resolveArt: ArtUrlResolver,
): Promise<AchievementAdminView[]> {
  const counts = await unlockedCounts(
    manager,
    rows.map((row) => row.id),
  );
  const slugs = [
    ...new Set(rows.flatMap((row) => row.prerequisite_slug ?? [])),
  ];
  const prerequisites = slugs.length
    ? await manager.getRepository(Achievement).find({
        where: { slug: In(slugs) },
        select: { slug: true, name: true },
      })
    : [];
  const nameOf = new Map(prerequisites.map((row) => [row.slug, row.name]));
  return Promise.all(
    rows.map(async (row) =>
      toView(
        row,
        counts.get(row.id) ?? 0,
        row.prerequisite_slug
          ? (nameOf.get(row.prerequisite_slug) ?? row.prerequisite_slug)
          : null,
        await resolveArt(row.image_url),
      ),
    ),
  );
}
