import { BadRequestException } from '@nestjs/common';
import {
  Achievement,
  AchievementCategory,
  AchievementRequirement,
} from './entities/achievement.entity';

/**
 * Regras puras do editor de conquistas do console. A regra de desbloqueio é só
 * uma das métricas que a trilha (`getTrail` + `buildMetrics`) já sabe medir,
 * com um valor mínimo e, opcionalmente, uma conquista anterior: nada de
 * expressão livre nem código.
 */

export interface RequirementSpec {
  /** Limite superior seguro do valor; o mínimo é sempre 1. */
  max: number;
  /** Frase do formulário e da prévia ("Concluir 10 aulas"). */
  text: (value: number) => string;
}

const plural = (value: number, one: string, many: string) =>
  `${value.toLocaleString('pt-BR')} ${value === 1 ? one : many}`;

export const REQUIREMENT_SPECS: Record<
  AchievementRequirement,
  RequirementSpec
> = {
  [AchievementRequirement.LESSONS_COMPLETED]: {
    max: 10_000,
    text: (n) => `Concluir ${plural(n, 'aula', 'aulas')}`,
  },
  [AchievementRequirement.CHALLENGES_COMPLETED]: {
    max: 10_000,
    text: (n) =>
      `Concluir ${plural(n, 'desafio de segurança', 'desafios de segurança')}`,
  },
  [AchievementRequirement.ARCADE_PLAYS]: {
    max: 100_000,
    text: (n) => `Jogar ${plural(n, 'partida', 'partidas')} nos Jogos`,
  },
  [AchievementRequirement.PERFECT_ARCADE_RUNS]: {
    max: 100_000,
    text: (n) =>
      `Fazer ${plural(n, 'partida perfeita', 'partidas perfeitas')} nos Jogos`,
  },
  [AchievementRequirement.STREAK]: {
    max: 3650,
    text: (n) =>
      `Manter ${plural(n, 'dia seguido', 'dias seguidos')} de acesso`,
  },
  [AchievementRequirement.LEVEL]: {
    max: 1000,
    text: (n) => `Alcançar o nível ${n.toLocaleString('pt-BR')}`,
  },
  [AchievementRequirement.TOTAL_XP]: {
    max: 1_000_000,
    text: (n) => `Acumular ${n.toLocaleString('pt-BR')} XP`,
  },
};

export const TITLE_MIN = 3;
export const TITLE_MAX = 80;
export const DESCRIPTION_MIN = 5;
export const DESCRIPTION_MAX = 300;
/** Chaves digitais por conquista: as do catálogo vão de 1 a 8. */
export const REWARD_MAX = 20;
export const TIER_MAX = 10;
export const ORDER_MAX = 100_000;

/** Ícone reserva (sem arte) de cada coleção; o console não escolhe ícone. */
export const CATEGORY_ICON: Record<AchievementCategory, string> = {
  [AchievementCategory.SENTINEL]: 'shield-check',
  [AchievementCategory.SPECIALIST]: 'book-open-check',
  [AchievementCategory.INVESTIGATOR]: 'search',
  [AchievementCategory.CONSISTENCY]: 'flame',
  [AchievementCategory.ELITE]: 'trophy',
};

/** Linha da coleção no álbum (`position_y` do catálogo). */
export const CATEGORY_ROW: Record<AchievementCategory, number> = {
  [AchievementCategory.SENTINEL]: 0,
  [AchievementCategory.SPECIALIST]: 1,
  [AchievementCategory.INVESTIGATOR]: 2,
  [AchievementCategory.CONSISTENCY]: 3,
  [AchievementCategory.ELITE]: 4,
};

/**
 * Artes prontas que o admin pode escolher: as mesmas de
 * `frontend/src/assets/static/achievements` (o nome é o arquivo sem extensão).
 */
export const ACHIEVEMENT_GALLERY = [
  'sentinela-primeira-missao',
  'sentinela-em-acao',
  'sentinela-veterano',
  'sentinela-implacavel',
  'especialista-primeira-aula',
  'especialista-dedicado',
  'especialista-da-academia',
  'mestre-do-conhecimento',
  'investigador-primeira-partida',
  'investigador-dez-partidas',
  'investigador-perfeito',
  'investigador-lendario',
  'consistencia-primeiro-dia',
  'consistencia-tres-dias',
  'consistencia-sete-dias',
  'consistencia-trinta-dias',
  'elite-nivel-dois',
  'elite-nivel-cinco',
  'elite-nivel-dez',
  'elite-vinte-cinco-mil',
] as const;

export const GALLERY_PREFIX = 'galeria:';
/** Arte enviada pelo console (mesmo fluxo dos colecionáveis), já confirmada no bucket. */
export const UPLOADED_ART_PATTERN =
  /^s3:\/\/[A-Za-z0-9.-]+\/collectibles\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|svg)$/;

export function isGalleryArt(value: string | null | undefined): boolean {
  return (
    typeof value === 'string' &&
    value.startsWith(GALLERY_PREFIX) &&
    (ACHIEVEMENT_GALLERY as readonly string[]).includes(
      value.slice(GALLERY_PREFIX.length),
    )
  );
}

export function isUploadedArt(value: string | null | undefined): boolean {
  return typeof value === 'string' && UPLOADED_ART_PATTERN.test(value);
}

/** Métricas que o editor oferece: todas as que a trilha mede, nenhuma a mais. */
export const EDITOR_REQUIREMENTS = Object.keys(
  REQUIREMENT_SPECS,
) as AchievementRequirement[];

export function isEditorRequirement(
  value: unknown,
): value is AchievementRequirement {
  return (
    typeof value === 'string' &&
    (EDITOR_REQUIREMENTS as string[]).includes(value)
  );
}

/** Confere a métrica e o valor da regra contra o que o avaliador mede. */
export function assertRequirement(type: unknown, value: unknown) {
  if (!isEditorRequirement(type)) {
    throw new BadRequestException(
      'Regra de desbloqueio inválida: escolha uma das metas da lista.',
    );
  }
  const { max } = REQUIREMENT_SPECS[type];
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > max
  ) {
    throw new BadRequestException(
      `A meta deve ser um número inteiro entre 1 e ${max.toLocaleString('pt-BR')}.`,
    );
  }
}

/** Frase da regra em linguagem clara, com a conquista anterior quando houver. */
export function ruleText(
  type: AchievementRequirement,
  value: number,
  prerequisiteName?: string | null,
): string {
  const spec = REQUIREMENT_SPECS[type];
  const base = spec ? spec.text(value) : `${type} ≥ ${value}`;
  return prerequisiteName
    ? `${base}, depois de ganhar “${prerequisiteName}”`
    : base;
}

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const MARKUP = /<[^>]*>|&[#a-z0-9]+;/i;

/**
 * Título e descrição são texto puro: sem marcação, sem caracteres de
 * controle, espaços normalizados. A interface nunca interpreta HTML; isto
 * só evita gravar algo que pareça marcação para outros consumidores.
 */
export function plainText(
  value: unknown,
  label: string,
  min: number,
  max: number,
  { multiline = false } = {},
): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(`${label} é obrigatório.`);
  }
  const text = (
    multiline
      ? value.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ')
      : value.replace(/\s+/g, ' ')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (CONTROL.test(text)) {
    throw new BadRequestException(`${label} tem caracteres inválidos.`);
  }
  if (MARKUP.test(text)) {
    throw new BadRequestException(
      `${label} deve ser texto simples, sem marcação.`,
    );
  }
  if (text.length < min || text.length > max) {
    throw new BadRequestException(
      `${label} deve ter entre ${min} e ${max} caracteres.`,
    );
  }
  return text;
}

type Ordered = Pick<Achievement, 'order_index' | 'tier'>;

/** A trilha percorre as conquistas por `order_index` e depois `tier`. */
export function comesBefore(a: Ordered, b: Ordered): boolean {
  return (
    a.order_index < b.order_index ||
    (a.order_index === b.order_index && a.tier < b.tier)
  );
}

/**
 * A conquista anterior precisa vir antes na ordem da trilha: é a ordem em
 * que `getTrail` decide o desbloqueio, e isso também impede ciclos.
 */
export function assertPrerequisiteOrder(
  prerequisite: Ordered & Pick<Achievement, 'name'>,
  target: Ordered,
) {
  if (!comesBefore(prerequisite, target)) {
    throw new BadRequestException(
      `A conquista anterior “${prerequisite.name}” precisa vir antes na ordem: use uma ordem maior que ${prerequisite.order_index}.`,
    );
  }
}
