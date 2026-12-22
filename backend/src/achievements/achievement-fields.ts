import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { S3Service } from '../conteudo/s3/s3.service';
import { Achievement } from './entities/achievement.entity';
import {
  ART_MIME_BY_EXT,
  artExtensionOf,
  artFormatLabel,
  validateArt,
} from './collectible-art';
import {
  assertRequirement,
  CATEGORY_ROW,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  isGalleryArt,
  isUploadedArt,
  plainText,
  TITLE_MAX,
  TITLE_MIN,
} from './achievement-editor-rules';
import { resolvePrerequisite } from './achievement-guards';
import type { AchievementInputDto } from './dto/achievement-admin.dto';

export type ArtStorage = Pick<
  S3Service,
  'toS3Uri' | 'headObject' | 'getObjectBuffer'
>;

/** A arte enviada precisa estar no bucket configurado, confirmada e no formato do selo. */
async function assertUploadedArt(s3: ArtStorage, art: string) {
  const prefix = s3.toS3Uri('');
  const key = art.slice(prefix.length);
  if (!art.startsWith(prefix) || !(await s3.headObject(key))) {
    throw new BadRequestException(
      'Arte não encontrada: envie e confirme de novo.',
    );
  }
  const verdict = validateArt(
    await s3.getObjectBuffer(key),
    ART_MIME_BY_EXT[artExtensionOf(key)],
  );
  if (!verdict.ok || verdict.format !== 'badge') {
    throw new BadRequestException(
      `A arte da conquista é um selo quadrado de ${artFormatLabel('badge')}.`,
    );
  }
}

/** `undefined` ou o valor já salvo (mesmo antigo) mantêm; senão, null, galeria ou arte enviada. */
async function applyArt(
  s3: ArtStorage,
  achievement: Achievement,
  art: string | null | undefined,
) {
  if (art === undefined || art === achievement.image_url) {
    achievement.image_url ??= null;
    return;
  }
  if (art === null || art === '') {
    achievement.image_url = null;
    return;
  }
  if (!isGalleryArt(art)) {
    if (!isUploadedArt(art)) {
      throw new BadRequestException(
        'Arte inválida: escolha da galeria ou envie uma imagem.',
      );
    }
    await assertUploadedArt(s3, art);
  }
  achievement.image_url = art;
}

/** Copia o formulário para a entidade, validando texto, regra, ordem e arte. */
export async function applyAchievementFields(
  manager: EntityManager,
  s3: ArtStorage,
  achievement: Achievement,
  dto: AchievementInputDto,
) {
  assertRequirement(dto.requirementType, dto.requirementValue);
  achievement.name = plainText(dto.name, 'O título', TITLE_MIN, TITLE_MAX);
  achievement.description = plainText(
    dto.description,
    'A descrição',
    DESCRIPTION_MIN,
    DESCRIPTION_MAX,
    { multiline: true },
  );
  achievement.category = dto.category;
  achievement.rarity = dto.rarity;
  achievement.requirement_type = dto.requirementType;
  achievement.requirement_value = dto.requirementValue;
  achievement.reward_prestige = dto.rewardPrestige;
  achievement.tier = dto.tier;
  achievement.order_index = dto.orderIndex;
  achievement.secret = dto.secret ?? achievement.secret ?? false;
  achievement.position_x = Math.max(0, dto.tier - 1);
  achievement.position_y = CATEGORY_ROW[dto.category];
  achievement.prerequisite_slug = await resolvePrerequisite(
    manager,
    achievement,
    dto.prerequisiteSlug ?? null,
  );
  await applyArt(s3, achievement, dto.art);
}
