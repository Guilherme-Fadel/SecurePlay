import {
  Achievement,
  AchievementRequirement,
} from './entities/achievement.entity';
import { Usuario } from '../usuario/usuario.entity';
import { UsuarioStats } from '../usuario-stats/usuario-stats.entity';
import { UsuarioChallenge } from '../usuario-challenge/usuario-challenge.entity';
import { UsuarioAula } from '../conteudo/usuario-aula/usuario-aula.entity';
import { UsuarioArcadeStats } from '../arcade/entities/usuario-arcade-stats.entity';
import { UsuarioAchievement } from './entities/usuario-achievement.entity';
import { PrestigeTransaction } from './entities/prestige-transaction.entity';
import { PrestigeWallet } from './entities/prestige-wallet.entity';
import { AchievementsService } from './achievements.service';

/**
 * O que o editor de conquistas promete para a trilha do aluno: editar uma
 * conquista já ganha não a tira nem paga de novo; mudar a regra só vale para
 * desbloqueios futuros; desativar esconde de quem não ganhou e mantém para quem
 * ganhou.
 */

const repository = () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneOrFail: jest.fn(),
  count: jest.fn(),
  create: jest.fn((value: unknown) => value),
  save: jest.fn((value: unknown) => Promise.resolve(value)),
});

const lessonAchievement = (patch: Partial<Achievement> = {}) => ({
  id: 5,
  slug: 'especialista-dedicado',
  name: 'Aprendiz dedicado',
  description: 'Conclua 5 aulas.',
  category: 'specialist',
  rarity: 'uncommon',
  requirement_type: AchievementRequirement.LESSONS_COMPLETED,
  requirement_value: 5,
  tier: 1,
  icon: 'library',
  image_url: null,
  reward_prestige: 2,
  prerequisite_slug: null,
  position_x: 0,
  position_y: 1,
  order_index: 60,
  secret: false,
  active: true,
  ...patch,
});

function setup(options: {
  definitions: ReturnType<typeof lessonAchievement>[];
  records: Array<Record<string, unknown>>;
  ledgerKeys: string[];
  lessons: number;
  s3?: { resolveImageUrl: jest.Mock };
}) {
  const wallet = { usuario_id: 7, balance: 10, total_earned: 10 };
  const definitions = repository();
  definitions.find.mockResolvedValue(options.definitions);
  const records = repository();
  records.find.mockResolvedValue(options.records);
  const transactions = repository();
  transactions.find.mockResolvedValue(
    options.ledgerKeys.map((source_key) => ({ source_key })),
  );
  const wallets = repository();
  wallets.findOne.mockResolvedValue(wallet);
  wallets.findOneOrFail.mockResolvedValue(wallet);
  const stats = repository();
  // XP 0: nenhum marco de nível pendente, o ledger só recebe a conquista.
  stats.findOne.mockResolvedValue({ total_points: 0, current_streak: 0 });
  const challenges = repository();
  challenges.count.mockResolvedValue(0);
  const lessons = repository();
  lessons.count.mockResolvedValue(options.lessons);
  const arcade = repository();
  arcade.find.mockResolvedValue([]);
  const manager = {
    query: jest.fn().mockResolvedValue([]),
    getRepository: (entity: unknown) =>
      new Map<unknown, unknown>([
        [Usuario, { findOneOrFail: jest.fn().mockResolvedValue({ id: 7 }) }],
        [Achievement, definitions],
        [UsuarioAchievement, records],
        [PrestigeWallet, wallets],
        [PrestigeTransaction, transactions],
        [UsuarioStats, stats],
        [UsuarioChallenge, challenges],
        [UsuarioAula, lessons],
        [UsuarioArcadeStats, arcade],
      ]).get(entity),
  };
  const transaction = jest.fn((callback: (value: unknown) => unknown) =>
    callback(manager),
  );
  const service = new AchievementsService(
    {} as never,
    {} as never,
    { manager, transaction } as never,
    undefined,
    undefined,
    options.s3 as never,
  );
  return { service, transactions, records, transaction, wallet, definitions };
}

describe('Trilha depois de editar uma conquista', () => {
  it('já ganha: subir a meta e a recompensa não tira nem paga de novo (os dois caminhos)', async () => {
    const unlocked = {
      achievement_id: 5,
      progress: 5,
      unlocked: true,
      unlocked_at: new Date('2026-10-01'),
    };
    // Editada: meta 5 -> 30 e recompensa 2 -> 8. O aluno tem só 6 aulas.
    const edited = lessonAchievement({
      requirement_value: 30,
      reward_prestige: 8,
    });
    const { service, transactions, records, transaction, wallet } = setup({
      definitions: [edited],
      records: [unlocked],
      ledgerKeys: ['achievement:especialista-dedicado'],
      lessons: 6,
    });
    const trail = await service.getTrail(7);
    // O progresso gravado (5) difere da nova meta (30): cai no caminho transacional.
    expect(transaction).toHaveBeenCalled();
    expect(trail.nodes[0]).toMatchObject({
      status: 'unlocked',
      progress: 30,
      target: 30,
      rewardPrestige: 8,
    });
    expect(transactions.save).not.toHaveBeenCalled();
    expect(wallet.balance).toBe(10);
    expect(records.save).toHaveBeenCalledWith(
      expect.objectContaining({ unlocked: true, progress: 30 }),
    );

    // Já sincronizado: o caminho só de leitura também não paga.
    unlocked.progress = 30;
    transaction.mockClear();
    const again = await service.getTrail(7);
    expect(transaction).not.toHaveBeenCalled();
    expect(again.nodes[0].status).toBe('unlocked');
    expect(transactions.save).not.toHaveBeenCalled();
  });

  it('não ganha: a regra nova vale para o próximo desbloqueio, pagando uma vez a recompensa atual', async () => {
    const { service, transactions, wallet } = setup({
      // Meta baixada de 10 para 5; o aluno tem 6 aulas.
      definitions: [
        lessonAchievement({ requirement_value: 5, reward_prestige: 3 }),
      ],
      records: [
        { achievement_id: 5, progress: 6, unlocked: false, unlocked_at: null },
      ],
      ledgerKeys: [],
      lessons: 6,
    });
    const trail = await service.getTrail(7);
    expect(trail.nodes[0].status).toBe('unlocked');
    expect(transactions.save).toHaveBeenCalledTimes(1);
    expect(transactions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        source_key: 'achievement:especialista-dedicado',
        amount: 3,
      }),
    );
    expect(wallet.balance).toBe(13);
  });

  it('desativada: some para quem não ganhou e fica para quem ganhou, sem pagar de novo', async () => {
    const inactive = lessonAchievement({ active: false });
    const notWon = setup({
      definitions: [inactive],
      records: [
        { achievement_id: 5, progress: 2, unlocked: false, unlocked_at: null },
      ],
      ledgerKeys: [],
      lessons: 9,
    });
    const hidden = await notWon.service.getTrail(7);
    expect(hidden.nodes).toHaveLength(0);
    expect(hidden.summary.total).toBe(0);
    // Mesmo com 9 aulas, uma conquista desativada não é ganha por quem ainda não tinha.
    expect(notWon.transactions.save).not.toHaveBeenCalled();
    expect(notWon.records.save).not.toHaveBeenCalled();

    const won = setup({
      definitions: [inactive],
      records: [
        {
          achievement_id: 5,
          progress: 5,
          unlocked: true,
          unlocked_at: new Date(),
        },
      ],
      ledgerKeys: ['achievement:especialista-dedicado'],
      lessons: 9,
    });
    const kept = await won.service.getTrail(7);
    expect(kept.nodes.map((node) => node.status)).toEqual(['unlocked']);
    expect(kept.summary).toMatchObject({ unlocked: 1, total: 1 });
    expect(won.transactions.save).not.toHaveBeenCalled();
  });

  it('a consulta da trilha traz também as desativadas (para quem já ganhou)', async () => {
    const { service, definitions } = setup({
      definitions: [],
      records: [],
      ledgerKeys: [],
      lessons: 0,
    });
    await service.getTrail(7);
    for (const [options] of definitions.find.mock.calls as Array<
      [{ where?: unknown }]
    >) {
      expect(options.where).toBeUndefined();
    }
  });

  it('arte: galeria passa como está, enviada é assinada e antiga s3:// segue sem assinatura', async () => {
    const s3 = {
      resolveImageUrl: jest
        .fn()
        .mockResolvedValue('https://signed.example/a.png'),
    };
    const { service } = setup({
      definitions: [
        lessonAchievement({
          id: 1,
          slug: 'a',
          image_url: 'galeria:elite-nivel-dez',
          order_index: 1,
        }),
        lessonAchievement({
          id: 2,
          slug: 'b',
          image_url:
            's3://bucket/collectibles/0b9c2f4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f.png',
          order_index: 2,
        }),
        lessonAchievement({
          id: 3,
          slug: 'c',
          image_url: 's3://secureplay-media/achievements/pixel-v1/c.png',
          order_index: 3,
        }),
      ],
      records: [1, 2, 3].map((id) => ({
        achievement_id: id,
        progress: 0,
        unlocked: false,
        unlocked_at: null,
      })),
      ledgerKeys: [],
      lessons: 0,
      s3,
    });
    const trail = await service.getTrail(7);
    expect(trail.nodes.map((node) => node.artworkUrl)).toEqual([
      'galeria:elite-nivel-dez',
      'https://signed.example/a.png',
      null,
    ]);
    expect(s3.resolveImageUrl).toHaveBeenCalledTimes(1);
  });
});
