import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { FindOperator } from 'typeorm';
import { AdminAchievementsService } from './admin-achievements.service';
import {
  Achievement,
  AchievementCategory,
  AchievementRarity,
  AchievementRequirement,
} from './entities/achievement.entity';
import { UsuarioAchievement } from './entities/usuario-achievement.entity';
import { CosmeticItem } from './entities/cosmetic-item.entity';
import { CosmeticKit } from './entities/cosmetic-kit.entity';
import { PrestigeTransaction } from './entities/prestige-transaction.entity';
import { PrestigeWallet } from './entities/prestige-wallet.entity';
import type { AchievementInputDto } from './dto/achievement-admin.dto';

type Row = Record<string, unknown>;

/** Igualdade simples, `Not(x)` e `In([...])`: o que o serviço usa nos filtros. */
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (expected instanceof FindOperator) {
      const value = expected.value as unknown;
      if (expected.type === 'not') return row[key] !== value;
      if (expected.type === 'in')
        return (value as unknown[]).includes(row[key]);
      if (expected.type === 'like') {
        const needle = String(value).replace(/%/g, '').toLowerCase();
        return String(row[key]).toLowerCase().includes(needle);
      }
      throw new Error(`operador não suportado: ${expected.type}`);
    }
    return row[key] === expected;
  });
}

function table(rows: Row[]) {
  let nextId = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1;
  const filter = (where?: Row | Row[]) =>
    rows.filter((row) =>
      Array.isArray(where)
        ? where.some((option) => matches(row, option))
        : matches(row, where),
    );
  const qbState = { params: {} as Record<string, unknown> };
  const qb = {
    select: () => qb,
    addSelect: () => qb,
    setLock: jest.fn(() => qb),
    groupBy: () => qb,
    where: (_: string, params: Row) => {
      qbState.params = { ...params };
      return qb;
    },
    andWhere: (_: string, params: Row) => {
      Object.assign(qbState.params, params);
      return qb;
    },
    getRawMany: () => {
      const ids = qbState.params.ids as number[];
      const counts = new Map<number, number>();
      for (const row of rows) {
        if (ids.includes(row.achievement_id as number) && row.unlocked) {
          const id = row.achievement_id as number;
          counts.set(id, (counts.get(id) ?? 0) + 1);
        }
      }
      return Promise.resolve(
        [...counts].map(([id, total]) => ({
          id: String(id),
          total: String(total),
        })),
      );
    },
    getCount: () =>
      Promise.resolve(
        rows.filter((row) => row.achievement_id === qbState.params.id).length,
      ),
  };
  return {
    rows,
    qb,
    findOne: jest.fn(({ where }: { where: Row }) =>
      Promise.resolve(filter(where)[0] ?? null),
    ),
    find: jest.fn((options: { where?: Row | Row[] } = {}) =>
      Promise.resolve(filter(options.where)),
    ),
    findAndCount: jest.fn(
      (options: { where?: Row | Row[]; skip?: number; take?: number }) => {
        const found = filter(options.where);
        return Promise.resolve([
          found.slice(
            options.skip ?? 0,
            (options.skip ?? 0) + (options.take ?? 25),
          ),
          found.length,
        ]);
      },
    ),
    count: jest.fn((options: { where?: Row } = {}) =>
      Promise.resolve(filter(options.where).length),
    ),
    create: jest.fn((value: Row) => ({ ...value })),
    save: jest.fn((value: Row) => {
      if (!value.id) {
        value.id = nextId++;
        rows.push(value);
      }
      return Promise.resolve(value);
    }),
    delete: jest.fn((where: Row) => {
      const keep = rows.filter((row) => !matches(row, where));
      rows.splice(0, rows.length, ...keep);
      return Promise.resolve({ affected: 0 });
    }),
    createQueryBuilder: jest.fn(() => qb),
  };
}

const definition = (patch: Partial<Achievement> = {}): Row => ({
  id: 1,
  slug: 'especialista-primeira-aula',
  name: 'Primeiro aprendizado',
  description: 'Conclua sua primeira aula.',
  category: AchievementCategory.SPECIALIST,
  rarity: AchievementRarity.COMMON,
  requirement_type: AchievementRequirement.LESSONS_COMPLETED,
  requirement_value: 1,
  tier: 1,
  icon: 'book-open-check',
  image_url: null,
  reward_prestige: 1,
  prerequisite_slug: null,
  position_x: 0,
  position_y: 1,
  order_index: 50,
  secret: false,
  active: true,
  ...patch,
});

const input = (
  patch: Partial<AchievementInputDto> = {},
): AchievementInputDto => ({
  name: 'Primeiro aprendizado',
  slug: 'especialista-primeira-aula',
  description: 'Conclua sua primeira aula.',
  category: AchievementCategory.SPECIALIST,
  rarity: AchievementRarity.COMMON,
  requirementType: AchievementRequirement.LESSONS_COMPLETED,
  requirementValue: 1,
  prerequisiteSlug: null,
  rewardPrestige: 1,
  tier: 1,
  orderIndex: 50,
  ...patch,
});

function setup(
  initial: {
    achievements?: Row[];
    progress?: Row[];
    ledger?: Row[];
    items?: Row[];
    kits?: Row[];
  } = {},
) {
  const tables = new Map<unknown, ReturnType<typeof table>>([
    [Achievement, table(initial.achievements ?? [definition()])],
    [UsuarioAchievement, table(initial.progress ?? [])],
    [PrestigeTransaction, table(initial.ledger ?? [])],
    [PrestigeWallet, table([])],
    [CosmeticItem, table(initial.items ?? [])],
    [CosmeticKit, table(initial.kits ?? [])],
  ]);
  const manager = {
    getRepository: (entity: unknown) => {
      const found = tables.get(entity);
      if (!found) throw new Error('repositório inesperado');
      return found;
    },
    query: jest.fn().mockResolvedValue([{ total: 4 }]),
  };
  const dataSource = {
    manager,
    getRepository: manager.getRepository,
    transaction: jest.fn(
      async (callback: (value: typeof manager) => Promise<unknown>) => {
        // Transação: falhar desfaz as mudanças feitas nas tabelas.
        const snapshot = [...tables].map(
          ([entity, t]) => [entity, t.rows.map((row) => ({ ...row }))] as const,
        );
        try {
          return await callback(manager);
        } catch (error) {
          for (const [entity, rows] of snapshot) {
            const t = tables.get(entity)!;
            t.rows.splice(0, t.rows.length, ...rows);
          }
          throw error;
        }
      },
    ),
  };
  const audit = { registrar: jest.fn().mockResolvedValue(undefined) };
  const s3 = {
    toS3Uri: (key: string) => `s3://bucket/${key}`,
    resolveImageUrl: jest.fn((key: string) =>
      Promise.resolve(`https://signed.example/${key.split('/').pop()}`),
    ),
    headObject: jest.fn().mockResolvedValue({ contentLength: 100 }),
    getObjectBuffer: jest.fn(),
  };
  const service = new AdminAchievementsService(
    dataSource as never,
    audit as never,
    s3 as never,
  );
  return {
    service,
    audit,
    s3,
    manager,
    achievements: tables.get(Achievement)!,
    progress: tables.get(UsuarioAchievement)!,
    ledger: tables.get(PrestigeTransaction)!,
    wallets: tables.get(PrestigeWallet)!,
  };
}

function png(width: number, height: number) {
  const buffer = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}
const UPLOADED =
  's3://bucket/collectibles/0b9c2f4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f.png';

describe('AdminAchievementsService — cadastro', () => {
  it('cria como rascunho, com texto normalizado, ícone da coleção e auditoria', async () => {
    const { service, audit, achievements } = setup({ achievements: [] });
    const view = await service.create(
      7,
      input({
        slug: 'aprendiz-de-palavras',
        name: '  Aprendiz   de palavras ',
        requirementValue: 10,
      }),
    );
    expect(view).toMatchObject({
      slug: 'aprendiz-de-palavras',
      name: 'Aprendiz de palavras',
      active: false,
      icon: 'book-open-check',
      ruleText: 'Concluir 10 aulas',
      unlockedCount: 0,
    });
    expect(achievements.rows).toHaveLength(1);
    expect(audit.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        empresaId: 0,
        atorId: 7,
        acao: 'achievement.created',
        alvoTipo: 'achievement',
      }),
      expect.anything(),
    );
  });

  it('recusa slug repetido', async () => {
    const { service } = setup();
    await expect(service.create(7, input())).rejects.toThrow(ConflictException);
  });

  it.each([
    [
      { requirementType: 'xp_season' as AchievementRequirement },
      /metas da lista/,
    ],
    [{ requirementValue: 10_001 }, /entre 1 e 10\.000/],
    [{ name: '<b>Oi</b>' }, /texto simples/],
    [{ description: 'Oi' }, /entre 5 e 300/],
  ])('recusa campo inválido %p', async (patch, message) => {
    const { service, achievements } = setup({ achievements: [] });
    await expect(
      service.create(7, input({ slug: 'nova', ...patch })),
    ).rejects.toThrow(message);
    expect(achievements.rows).toHaveLength(0);
  });

  it('valida a conquista anterior: existe, não é ela mesma e vem antes', async () => {
    const { service } = setup();
    await expect(
      service.create(
        7,
        input({ slug: 'nova', prerequisiteSlug: 'nao-existe' }),
      ),
    ).rejects.toThrow(/não encontrada/);
    await expect(
      service.update(
        7,
        1,
        input({ prerequisiteSlug: 'especialista-primeira-aula' }),
      ),
    ).rejects.toThrow(/dela mesma/);
    await expect(
      service.create(
        7,
        input({
          slug: 'nova',
          prerequisiteSlug: 'especialista-primeira-aula',
          orderIndex: 40,
        }),
      ),
    ).rejects.toThrow(/precisa vir antes/);
    const ok = await service.create(
      7,
      input({
        slug: 'nova',
        prerequisiteSlug: 'especialista-primeira-aula',
        orderIndex: 60,
      }),
    );
    expect(ok.ruleText).toBe(
      'Concluir 1 aula, depois de ganhar “Primeiro aprendizado”',
    );
  });

  it('não deixa mudar a ordem para antes de quem depende dela', async () => {
    const { service } = setup({
      achievements: [
        definition(),
        definition({
          id: 2,
          slug: 'segunda',
          name: 'Segunda',
          order_index: 60,
          prerequisite_slug: 'especialista-primeira-aula',
        }),
      ],
    });
    await expect(
      service.update(7, 1, input({ orderIndex: 70 })),
    ).rejects.toThrow(/depois de quem depende/);
  });

  it('arte: galeria, valor já salvo (mesmo antigo), envio validado como selo e recusa do resto', async () => {
    const legacy = 's3://secureplay-media/achievements/pixel-v1/x.png';
    const { service, s3, achievements } = setup({
      achievements: [definition({ image_url: legacy })],
    });
    await service.update(7, 1, input({ art: legacy }));
    expect(achievements.rows[0].image_url).toBe(legacy);
    await service.update(7, 1, input({ art: 'galeria:elite-nivel-dez' }));
    expect(achievements.rows[0].image_url).toBe('galeria:elite-nivel-dez');
    await expect(
      service.update(7, 1, input({ art: 'https://evil.example/x.png' })),
    ).rejects.toThrow(/Arte inválida/);
    await expect(
      service.update(7, 1, input({ art: 'galeria:nao-existe' })),
    ).rejects.toThrow(/Arte inválida/);
    s3.getObjectBuffer.mockResolvedValueOnce(png(956, 1080));
    await expect(
      service.update(7, 1, input({ art: UPLOADED })),
    ).rejects.toThrow(/selo quadrado/);
    s3.getObjectBuffer.mockResolvedValueOnce(png(384, 384));
    const view = await service.update(7, 1, input({ art: UPLOADED }));
    expect(view.art).toBe(UPLOADED);
    expect(view.artUrl).toMatch(/^https:\/\/signed\.example\//);
    await service.update(7, 1, input({ art: null }));
    expect(achievements.rows[0].image_url).toBeNull();
  });
});

describe('AdminAchievementsService — quem já ganhou', () => {
  it('editar não mexe no progresso nem no ledger, não muda o slug e audita os campos', async () => {
    const { service, audit, progress, ledger, wallets } = setup({
      progress: [
        {
          id: 1,
          usuario_id: 5,
          achievement_id: 1,
          unlocked: true,
          progress: 1,
        },
      ],
      ledger: [
        {
          id: 1,
          usuario_id: 5,
          source_key: 'achievement:especialista-primeira-aula',
          amount: 1,
        },
      ],
    });
    await expect(
      service.update(7, 1, input({ slug: 'outro-slug' })),
    ).rejects.toThrow(/identificador não pode ser alterado/);
    const view = await service.update(
      7,
      1,
      input({ rewardPrestige: 8, requirementValue: 30 }),
    );
    expect(view).toMatchObject({
      rewardPrestige: 8,
      requirementValue: 30,
      unlockedCount: 1,
    });
    expect(progress.save).not.toHaveBeenCalled();
    expect(progress.delete).not.toHaveBeenCalled();
    expect(ledger.save).not.toHaveBeenCalled();
    expect(wallets.save).not.toHaveBeenCalled();
    expect(audit.registrar).toHaveBeenLastCalledWith(
      expect.objectContaining({
        acao: 'achievement.updated',
        detalhes: {
          slug: 'especialista-primeira-aula',
          campos: ['requirement_value', 'reward_prestige'],
        },
      }),
      expect.anything(),
    );
  });

  it('desativar mantém o registro de quem ganhou e audita', async () => {
    const { service, audit, progress } = setup({
      progress: [{ id: 1, usuario_id: 5, achievement_id: 1, unlocked: true }],
    });
    const view = await service.archive(7, 1);
    expect(view.active).toBe(false);
    expect(progress.rows).toHaveLength(1);
    expect(audit.registrar).toHaveBeenLastCalledWith(
      expect.objectContaining({ acao: 'achievement.archived' }),
      expect.anything(),
    );
  });

  it('desativar é recusado quando algo publicado depende dela', async () => {
    const dependent = setup({
      achievements: [
        definition(),
        definition({
          id: 2,
          slug: 'segunda',
          name: 'Segunda',
          order_index: 60,
          prerequisite_slug: 'especialista-primeira-aula',
        }),
      ],
    });
    await expect(dependent.service.archive(7, 1)).rejects.toThrow(
      /“Segunda” depende/,
    );
    const collectible = setup({
      items: [
        {
          id: 3,
          name: 'Capa do saber',
          active: true,
          required_achievement_slug: null,
          unlock_rule: {
            mode: 'all',
            conditions: [
              { metric: 'achievement', slug: 'especialista-primeira-aula' },
            ],
          },
        },
      ],
    });
    await expect(collectible.service.archive(7, 1)).rejects.toThrow(
      /Capa do saber/,
    );
    const inactiveOnly = setup({
      kits: [
        {
          id: 4,
          name: 'Kit antigo',
          active: false,
          unlock_rule: {
            mode: 'all',
            conditions: [
              { metric: 'achievement', slug: 'especialista-primeira-aula' },
            ],
          },
        },
      ],
    });
    await expect(inactiveOnly.service.archive(7, 1)).resolves.toMatchObject({
      active: false,
    });
  });

  it('publicar exige a conquista anterior publicada', async () => {
    const { service } = setup({
      achievements: [
        definition({ active: false }),
        definition({
          id: 2,
          slug: 'segunda',
          name: 'Segunda',
          order_index: 60,
          active: false,
          prerequisite_slug: 'especialista-primeira-aula',
        }),
      ],
    });
    await expect(service.publish(7, 2)).rejects.toThrow(/Publique antes/);
    await service.publish(7, 1);
    await expect(service.publish(7, 2)).resolves.toMatchObject({
      active: true,
    });
  });

  it('excluir: recusado se alguém ganhou (nada é apagado); permitido sem ganhadores', async () => {
    const won = setup({
      progress: [
        { id: 1, usuario_id: 5, achievement_id: 1, unlocked: true },
        { id: 2, usuario_id: 6, achievement_id: 1, unlocked: false },
      ],
    });
    await expect(won.service.remove(7, 1)).rejects.toThrow(/1 aluno já ganhou/);
    expect(won.achievements.rows).toHaveLength(1);
    expect(won.progress.rows).toHaveLength(2);
    expect(won.progress.qb.setLock).toHaveBeenCalledWith('pessimistic_write');

    const paidOnly = setup({
      ledger: [
        {
          id: 1,
          usuario_id: 5,
          source_key: 'achievement:especialista-primeira-aula',
        },
      ],
    });
    await expect(paidOnly.service.remove(7, 1)).rejects.toThrow(
      ConflictException,
    );

    const free = setup({
      progress: [{ id: 2, usuario_id: 6, achievement_id: 1, unlocked: false }],
    });
    await expect(free.service.remove(7, 1)).resolves.toEqual({ ok: true });
    expect(free.achievements.rows).toHaveLength(0);
    expect(free.progress.rows).toHaveLength(0);
    expect(free.audit.registrar).toHaveBeenLastCalledWith(
      expect.objectContaining({ acao: 'achievement.deleted' }),
      expect.anything(),
    );
  });

  it('excluir é recusado quando outra conquista ou colecionável a cita', async () => {
    const { service, achievements } = setup({
      achievements: [
        definition(),
        definition({
          id: 2,
          slug: 'segunda',
          name: 'Segunda',
          order_index: 60,
          active: false,
          prerequisite_slug: 'especialista-primeira-aula',
        }),
      ],
    });
    await expect(service.remove(7, 1)).rejects.toThrow(/Não dá para excluir/);
    expect(achievements.rows).toHaveLength(2);
  });

  it('id inexistente é 404', async () => {
    const { service } = setup();
    await expect(service.archive(7, 99)).rejects.toThrow(NotFoundException);
  });
});

describe('AdminAchievementsService — listagem e prévia', () => {
  it('lista na ordem da trilha com busca, estado e contagem de quem ganhou', async () => {
    const { service } = setup({
      achievements: [
        definition({
          id: 2,
          slug: 'b',
          name: 'Bravo',
          order_index: 20,
          active: false,
        }),
        definition({ id: 1, slug: 'a', name: 'Alfa', order_index: 10 }),
      ],
      progress: [{ id: 1, usuario_id: 5, achievement_id: 1, unlocked: true }],
    });
    const all = await service.list({ page: 1, pageSize: 25 });
    expect(all.total).toBe(2);
    expect(all.items.find((item) => item.slug === 'a')?.unlockedCount).toBe(1);
    const inactive = await service.list({ status: 'inactive' });
    expect(inactive.items.map((item) => item.slug)).toEqual(['b']);
    const search = await service.list({ search: 'alf' });
    expect(search.items.map((item) => item.slug)).toEqual(['a']);
  });

  it('prévia: só contagem agregada; pré-requisito desconhecido é 400', async () => {
    const { service, manager } = setup();
    const result = await service.previewCount({
      requirementType: AchievementRequirement.ARCADE_PLAYS,
      requirementValue: 5,
      prerequisiteSlug: 'especialista-primeira-aula',
    });
    expect(Object.keys(result).sort()).toEqual(
      ['available', 'capped', 'computedAt', 'count'].sort(),
    );
    expect(result).toMatchObject({ available: true, count: 4 });
    expect(manager.query.mock.calls[0][1]).toEqual([5, 'user', 1]);
    await expect(
      service.previewCount({
        requirementType: AchievementRequirement.ARCADE_PLAYS,
        requirementValue: 5,
        prerequisiteSlug: 'nao-existe',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
