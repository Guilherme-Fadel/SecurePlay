import { EntityManager } from 'typeorm';
import { Role } from '../auth/roles.enum';
import { xpForLevel } from '../common/utils/xp.utils';
import { AchievementRequirement } from './entities/achievement.entity';

/**
 * Prévia do editor: quantos alunos atenderiam a regra hoje. Só uma contagem
 * agregada (sem nomes nem ids), limitada a `PREVIEW_CAP` linhas, com tempo
 * máximo no banco e no Node e cache curto em memória. Lê as mesmas fontes que
 * `buildMetrics` usa na trilha.
 */

export const PREVIEW_CAP = 10_000;
export const PREVIEW_TIMEOUT_MS = 3_000;
export const PREVIEW_TTL_MS = 60_000;
const PREVIEW_CACHE_MAX = 200;

export interface PreviewRule {
  requirementType: AchievementRequirement;
  requirementValue: number;
  /** Id da conquista anterior já resolvido; null sem pré-requisito. */
  prerequisiteId: number | null;
}

export type PreviewResult =
  | { available: true; count: number; capped: boolean; computedAt: string }
  | { available: false; reason: 'timeout' | 'error' };

type SqlPart = { join: string; where: string; params: unknown[] };

const SUM_METRIC: Partial<Record<AchievementRequirement, string>> = {
  [AchievementRequirement.ARCADE_PLAYS]: 'total_plays',
  [AchievementRequirement.PERFECT_ARCADE_RUNS]: 'perfect_runs',
};

const COUNT_TABLE: Partial<Record<AchievementRequirement, string>> = {
  [AchievementRequirement.CHALLENGES_COMPLETED]: 'usuario_challenge',
  [AchievementRequirement.LESSONS_COMPLETED]: 'usuario_aula',
};

/** Filtro SQL da métrica; os nomes de tabela e coluna vêm de mapas fixos, nunca do cliente. */
function metricPart(type: AchievementRequirement, value: number): SqlPart {
  switch (type) {
    case AchievementRequirement.TOTAL_XP:
      return {
        join: 'INNER JOIN `usuario_stats` s ON s.`usuario_id` = u.`id`',
        where: 's.`total_points` >= ?',
        params: [value],
      };
    case AchievementRequirement.LEVEL:
      return {
        join: 'INNER JOIN `usuario_stats` s ON s.`usuario_id` = u.`id`',
        where: 's.`total_points` >= ?',
        params: [xpForLevel(value)],
      };
    case AchievementRequirement.STREAK:
      return {
        join: 'INNER JOIN `usuario_stats` s ON s.`usuario_id` = u.`id`',
        where: 's.`current_streak` >= ?',
        params: [value],
      };
    case AchievementRequirement.CHALLENGES_COMPLETED:
    case AchievementRequirement.LESSONS_COMPLETED: {
      const table = COUNT_TABLE[type] as string;
      return {
        join: `INNER JOIN (SELECT \`usuario_id\` FROM \`${table}\` WHERE \`completed\` = 1 GROUP BY \`usuario_id\` HAVING COUNT(*) >= ?) m ON m.\`usuario_id\` = u.\`id\``,
        where: '1 = 1',
        params: [value],
      };
    }
    case AchievementRequirement.ARCADE_PLAYS:
    case AchievementRequirement.PERFECT_ARCADE_RUNS: {
      const column = SUM_METRIC[type] as string;
      return {
        join: `INNER JOIN (SELECT \`usuario_id\` FROM \`usuario_arcade_stats\` GROUP BY \`usuario_id\` HAVING SUM(\`${column}\`) >= ?) m ON m.\`usuario_id\` = u.\`id\``,
        where: '1 = 1',
        params: [value],
      };
    }
  }
}

/** Consulta parametrizada da contagem (exportada para teste). */
export function previewSql(rule: PreviewRule): {
  sql: string;
  params: unknown[];
} {
  const metric = metricPart(rule.requirementType, rule.requirementValue);
  const prerequisite =
    rule.prerequisiteId === null
      ? ''
      : ' AND EXISTS (SELECT 1 FROM `usuario_achievement` ua WHERE ua.`usuario_id` = u.`id` AND ua.`achievement_id` = ? AND ua.`unlocked` = 1)';
  const sql =
    `SELECT /*+ MAX_EXECUTION_TIME(${PREVIEW_TIMEOUT_MS}) */ COUNT(*) AS total FROM (` +
    `SELECT u.\`id\` FROM \`usuario\` u ${metric.join} ` +
    `WHERE u.\`role\` = ? AND u.\`active\` = 1 AND ${metric.where}${prerequisite} ` +
    `LIMIT ${PREVIEW_CAP + 1}) capped`;
  // A ordem dos parâmetros segue a ordem dos `?` no texto: join, role, where, pré-requisito.
  const joinParams = metric.join.includes('?') ? metric.params : [];
  const whereParams = metric.join.includes('?') ? [] : metric.params;
  return {
    sql,
    params: [
      ...joinParams,
      Role.USER,
      ...whereParams,
      ...(rule.prerequisiteId === null ? [] : [rule.prerequisiteId]),
    ],
  };
}

const cacheKey = (rule: PreviewRule) =>
  `${rule.requirementType}:${rule.requirementValue}:${rule.prerequisiteId ?? ''}`;

/** Contador com cache curto e pedidos iguais em andamento compartilhados. */
export class AchievementPreviewCounter {
  private readonly cache = new Map<
    string,
    { result: PreviewResult; expiresAt: number }
  >();
  private readonly pending = new Map<string, Promise<PreviewResult>>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly timeoutMs = PREVIEW_TIMEOUT_MS,
  ) {}

  async count(
    manager: EntityManager,
    rule: PreviewRule,
  ): Promise<PreviewResult> {
    const key = cacheKey(rule);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.result;
    const running = this.pending.get(key);
    if (running) return running;
    const task = this.run(manager, rule).then((result) => {
      if (result.available) this.remember(key, result);
      return result;
    });
    this.pending.set(key, task);
    try {
      return await task;
    } finally {
      this.pending.delete(key);
    }
  }

  private remember(key: string, result: PreviewResult) {
    if (this.cache.size >= PREVIEW_CACHE_MAX) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, { result, expiresAt: this.now() + PREVIEW_TTL_MS });
  }

  private async run(
    manager: EntityManager,
    rule: PreviewRule,
  ): Promise<PreviewResult> {
    const { sql, params } = previewSql(rule);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<PreviewResult>((resolve) => {
      timer = setTimeout(
        () => resolve({ available: false, reason: 'timeout' }),
        this.timeoutMs,
      );
    });
    const query = manager
      .query(sql, params)
      .then((rows: Array<{ total: number | string }>): PreviewResult => {
        const total = Number(rows?.[0]?.total ?? 0);
        return {
          available: true,
          count: Math.min(total, PREVIEW_CAP),
          capped: total > PREVIEW_CAP,
          computedAt: new Date(this.now()).toISOString(),
        };
      })
      .catch((): PreviewResult => ({ available: false, reason: 'error' }));
    try {
      return await Promise.race([query, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
