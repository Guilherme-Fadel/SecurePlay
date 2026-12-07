import { BadRequestException, ConflictException } from '@nestjs/common';
import { EntityManager, Not } from 'typeorm';
import { Achievement } from './entities/achievement.entity';
import { CosmeticItem } from './entities/cosmetic-item.entity';
import { CosmeticKit } from './entities/cosmetic-kit.entity';
import {
  assertPrerequisiteOrder,
  comesBefore,
} from './achievement-editor-rules';

/**
 * Integridade do catálogo no editor: a conquista anterior existe e vem antes,
 * nada publicado fica dependendo de uma conquista desativada ou excluída.
 */

const names = (rows: Array<{ name: string }>) =>
  rows
    .slice(0, 3)
    .map((row) => `“${row.name}”`)
    .join(', ') + (rows.length > 3 ? ` e mais ${rows.length - 3}` : '');

/** Regra de colecionável que cita a conquista (regra nova ou campo antigo). */
function citesAchievement(
  row: {
    unlock_rule: CosmeticItem['unlock_rule'];
    required_achievement_slug?: string | null;
  },
  slug: string,
) {
  return (
    row.required_achievement_slug === slug ||
    (row.unlock_rule?.conditions ?? []).some(
      (condition) =>
        condition.metric === 'achievement' && condition.slug === slug,
    )
  );
}

/** Conquista anterior: existe, não é a própria e vem antes na ordem da trilha. */
export async function resolvePrerequisite(
  manager: EntityManager,
  achievement: Achievement,
  slug: string | null,
): Promise<string | null> {
  if (!slug) return null;
  if (slug === achievement.slug) {
    throw new BadRequestException('A conquista não pode depender dela mesma.');
  }
  const prerequisite = await manager
    .getRepository(Achievement)
    .findOne({ where: { slug } });
  if (!prerequisite) {
    throw new BadRequestException('Conquista anterior não encontrada.');
  }
  assertPrerequisiteOrder(prerequisite, achievement);
  return prerequisite.slug;
}

/** Publicar exige a conquista anterior também publicada (senão ninguém novo a alcança). */
export async function assertPublishable(
  manager: EntityManager,
  achievement: Achievement,
) {
  if (!achievement.prerequisite_slug) return;
  const prerequisite = await manager
    .getRepository(Achievement)
    .findOne({ where: { slug: achievement.prerequisite_slug } });
  if (!prerequisite?.active) {
    throw new BadRequestException(
      'Publique antes a conquista anterior, ou tire-a da regra.',
    );
  }
}

/** Mudar a ordem não pode deixar quem depende desta antes dela na trilha. */
export async function assertDependentsOrder(
  manager: EntityManager,
  achievement: Achievement,
) {
  const dependents = await manager.getRepository(Achievement).find({
    where: { prerequisite_slug: achievement.slug, id: Not(achievement.id) },
  });
  const misplaced = dependents.filter((row) => !comesBefore(achievement, row));
  if (misplaced.length) {
    throw new BadRequestException(
      `Esta ordem deixaria a conquista depois de quem depende dela: ${names(misplaced)}.`,
    );
  }
}

/**
 * Nada pode depender da conquista: outras conquistas (conquista anterior) e
 * colecionáveis (exigências). Ao desativar contam só os publicados.
 */
export async function assertNotReferenced(
  manager: EntityManager,
  achievement: Achievement,
  verb: 'excluir' | 'desativar',
) {
  const state = verb === 'desativar' ? { active: true } : {};
  const dependents = await manager.getRepository(Achievement).find({
    where: {
      prerequisite_slug: achievement.slug,
      id: Not(achievement.id),
      ...state,
    },
    select: { id: true, name: true },
  });
  if (dependents.length) {
    throw new ConflictException(
      `Não dá para ${verb}: ${names(dependents)} ${dependents.length === 1 ? 'depende' : 'dependem'} desta conquista. Ajuste a conquista anterior delas antes.`,
    );
  }
  const [items, kits] = await Promise.all([
    manager.getRepository(CosmeticItem).find({
      where: state,
      select: {
        id: true,
        name: true,
        unlock_rule: true,
        required_achievement_slug: true,
      },
    }),
    manager.getRepository(CosmeticKit).find({
      where: state,
      select: { id: true, name: true, unlock_rule: true },
    }),
  ]);
  const collectibles = [...items, ...kits].filter((row) =>
    citesAchievement(row, achievement.slug),
  );
  if (collectibles.length) {
    throw new ConflictException(
      `Não dá para ${verb}: os colecionáveis ${names(collectibles)} exigem esta conquista. Ajuste as exigências deles antes.`,
    );
  }
}
