import { AchievementRequirement } from './entities/achievement.entity';
import {
  AchievementPreviewCounter,
  PREVIEW_CAP,
  PREVIEW_TTL_MS,
  previewSql,
} from './achievement-preview';

const rule = (
  requirementType = AchievementRequirement.LESSONS_COMPLETED,
  requirementValue = 10,
  prerequisiteId: number | null = null,
) => ({ requirementType, requirementValue, prerequisiteId });

const manager = (impl: () => Promise<unknown>) =>
  ({ query: jest.fn(impl) }) as unknown as {
    query: jest.Mock;
  } & Parameters<AchievementPreviewCounter['count']>[0];

describe('Prévia da regra — consulta', () => {
  it.each(Object.values(AchievementRequirement))(
    'conta só alunos ativos, limitada, com tempo máximo e parâmetros (%s)',
    (type) => {
      const { sql, params } = previewSql(rule(type, 7, 3));
      expect(sql).toMatch(
        /^SELECT \/\*\+ MAX_EXECUTION_TIME\(\d+\) \*\/ COUNT\(\*\)/,
      );
      expect(sql).toContain(`LIMIT ${PREVIEW_CAP + 1}`);
      expect(sql).toContain('u.`role` = ?');
      expect(sql).toContain('u.`active` = 1');
      // Sem nomes nem ids na saída: só a contagem.
      expect(sql).not.toMatch(/SELECT u\.`(name|nome|email)`/);
      expect(sql).not.toMatch(/FOR SHARE|LOCK IN SHARE MODE|FOR UPDATE/i);
      expect(sql.match(/\?/g)).toHaveLength(params.length);
      expect(params).toContain('user');
      expect(params[params.length - 1]).toBe(3);
    },
  );

  it('nível vira XP mínimo; agregadas usam HAVING; o pré-requisito exige desbloqueio', () => {
    expect(previewSql(rule(AchievementRequirement.LEVEL, 5)).params).toEqual([
      'user',
      5000,
    ]);
    const lessons = previewSql(
      rule(AchievementRequirement.LESSONS_COMPLETED, 10),
    );
    expect(lessons.sql).toContain('`usuario_aula`');
    expect(lessons.sql).toContain('HAVING COUNT(*) >= ?');
    expect(lessons.params).toEqual([10, 'user']);
    const plays = previewSql(rule(AchievementRequirement.ARCADE_PLAYS, 5, 9));
    expect(plays.sql).toContain('HAVING SUM(`total_plays`) >= ?');
    expect(plays.sql).toContain('ua.`unlocked` = 1');
    expect(plays.params).toEqual([5, 'user', 9]);
  });
});

describe('Prévia da regra — contador', () => {
  it('devolve só a contagem agregada e guarda em cache', async () => {
    const db = manager(() => Promise.resolve([{ total: '42' }]));
    const counter = new AchievementPreviewCounter(() => 1_000);
    const first = await counter.count(db, rule());
    expect(first).toEqual({
      available: true,
      count: 42,
      capped: false,
      computedAt: new Date(1_000).toISOString(),
    });
    await counter.count(db, rule());
    expect(db.query).toHaveBeenCalledTimes(1);
    await counter.count(db, rule(AchievementRequirement.LESSONS_COMPLETED, 11));
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  it('o cache expira', async () => {
    let now = 0;
    const db = manager(() => Promise.resolve([{ total: 1 }]));
    const counter = new AchievementPreviewCounter(() => now);
    await counter.count(db, rule());
    now = PREVIEW_TTL_MS + 1;
    await counter.count(db, rule());
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  it('pedidos iguais simultâneos fazem uma consulta só', async () => {
    const db = manager(() => Promise.resolve([{ total: 3 }]));
    const counter = new AchievementPreviewCounter();
    await Promise.all([counter.count(db, rule()), counter.count(db, rule())]);
    expect(db.query).toHaveBeenCalledTimes(1);
  });

  it('acima do limite diz "mais de"', async () => {
    const db = manager(() => Promise.resolve([{ total: PREVIEW_CAP + 1 }]));
    const result = await new AchievementPreviewCounter().count(db, rule());
    expect(result).toMatchObject({ count: PREVIEW_CAP, capped: true });
  });

  it('tempo esgotado ou erro: indisponível, sem cache', async () => {
    const slow = manager(() => new Promise(() => undefined));
    const counter = new AchievementPreviewCounter(Date.now, 5);
    expect(await counter.count(slow, rule())).toEqual({
      available: false,
      reason: 'timeout',
    });
    const broken = manager(() => Promise.reject(new Error('boom')));
    expect(await counter.count(broken, rule())).toEqual({
      available: false,
      reason: 'error',
    });
    const ok = manager(() => Promise.resolve([{ total: 2 }]));
    expect(await counter.count(ok, rule())).toMatchObject({ count: 2 });
  });
});
