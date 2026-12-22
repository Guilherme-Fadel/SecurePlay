import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  AchievementCategory,
  AchievementRarity,
  AchievementRequirement,
} from '../entities/achievement.entity';
import {
  DESCRIPTION_MAX,
  ORDER_MAX,
  REWARD_MAX,
  TIER_MAX,
  TITLE_MAX,
} from '../achievement-editor-rules';
import { SLUG_PATTERN } from './collectible-item.dto';

/**
 * Corpo do POST/PATCH de conquista (o PATCH exige o corpo completo, como nos
 * colecionáveis). Limites finos (texto puro, meta por métrica, ordem da
 * conquista anterior, arte) ficam no serviço, com mensagens em português.
 */
export class AchievementInputDto {
  @IsString()
  @MaxLength(TITLE_MAX + 40)
  name: string;

  @IsString()
  @MaxLength(80)
  @Matches(SLUG_PATTERN, {
    message: 'slug deve usar letras minúsculas, números e hífens',
  })
  slug: string;

  @IsString()
  @MaxLength(DESCRIPTION_MAX + 100)
  description: string;

  @IsEnum(AchievementCategory)
  category: AchievementCategory;

  @IsEnum(AchievementRarity)
  rarity: AchievementRarity;

  @IsEnum(AchievementRequirement)
  requirementType: AchievementRequirement;

  @IsInt()
  @Min(1)
  @Max(1_000_000)
  requirementValue: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(SLUG_PATTERN, { message: 'prerequisiteSlug inválido' })
  prerequisiteSlug?: string | null;

  @IsInt()
  @Min(0)
  @Max(REWARD_MAX)
  rewardPrestige: number;

  @IsInt()
  @Min(1)
  @Max(TIER_MAX)
  tier: number;

  @IsInt()
  @Min(0)
  @Max(ORDER_MAX)
  orderIndex: number;

  @IsOptional()
  @IsBoolean()
  secret?: boolean;

  /** `galeria:<nome>`, arte enviada (`s3://…/collectibles/<uuid>`), null ou o valor já salvo. */
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  art?: string | null;
}

export class AchievementPreviewDto {
  @IsEnum(AchievementRequirement)
  requirementType: AchievementRequirement;

  @IsInt()
  @Min(1)
  @Max(1_000_000)
  requirementValue: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(SLUG_PATTERN, { message: 'prerequisiteSlug inválido' })
  prerequisiteSlug?: string | null;
}

export const ACHIEVEMENT_STATUSES = ['active', 'inactive'] as const;
export type AchievementStatus = (typeof ACHIEVEMENT_STATUSES)[number];

/** Query da listagem: página e busca lenientes (o serviço normaliza); categoria e estado estritos. */
export class AchievementListQueryDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  pageSize?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(AchievementCategory)
  category?: AchievementCategory;

  @IsOptional()
  @IsIn(ACHIEVEMENT_STATUSES)
  status?: AchievementStatus;
}
