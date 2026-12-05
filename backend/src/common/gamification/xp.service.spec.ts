import { Test, TestingModule } from '@nestjs/testing';
import { XpService } from './xp.service';
import { RedisService } from '../../redis/redis.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { UsuarioStats } from '../../usuario-stats/usuario-stats.entity';

describe('XpService', () => {
  // O mock começa o ranking em 03/10/2026: com a data real, temporadas seguintes
  // fechariam e chamariam um fechamento que o mock não cobre. Fixa o mês de outubro.
  beforeAll(() => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    jest.setSystemTime(new Date('2026-10-20T15:00:00Z'));
  });
  afterAll(() => jest.useRealTimers());

  let service: XpService;
  let statsRepository: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let redisService: { incrBy: jest.Mock; recordRankingXp: jest.Mock };
  let eventEmitter: { emitAsync: jest.Mock };

  beforeEach(async () => {
    statsRepository = {
      findOne: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    };
    const userLock = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOneOrFail: jest.fn().mockResolvedValue({ id: 1 }),
    };
    const manager = {
      query: jest.fn().mockResolvedValue([]),
      connection: {
        query: jest.fn(async (sql: string) =>
          sql.includes('DATE_FORMAT')
            ? [{ start_local_at: '2026-10-03 00:00:00.000000' }]
            : [{ id: 1 }],
        ),
      },
      getRepository: jest.fn((entity) =>
        entity === UsuarioStats
          ? statsRepository
          : { createQueryBuilder: () => userLock },
      ),
      transaction: jest.fn(async (callback) => callback(manager)),
    };
    Object.assign(statsRepository, { manager });
    redisService = { incrBy: jest.fn(), recordRankingXp: jest.fn() };
    eventEmitter = { emitAsync: jest.fn().mockResolvedValue([]) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        XpService,
        { provide: 'USUARIO_STATS_REPOSITORY', useValue: statsRepository },
        { provide: RedisService, useValue: redisService },
        { provide: EventEmitter2, useValue: eventEmitter },
      ],
    }).compile();

    service = module.get<XpService>(XpService);
  });

  it('soma o XP em total_points de um stats existente', async () => {
    const stats = { usuario_id: 1, total_points: 100 };
    statsRepository.findOne.mockResolvedValue(stats);

    await service.creditXp(1, 50);

    expect(stats.total_points).toBe(150);
    expect(statsRepository.save).toHaveBeenCalledWith(stats);
    expect(redisService.recordRankingXp).toHaveBeenCalledWith(1, 100, 50);
  });

  it('acumula o XP do dia no Redis (xp-today) com TTL', async () => {
    statsRepository.findOne.mockResolvedValue({
      usuario_id: 1,
      total_points: 0,
    });

    await service.creditXp(1, 30);

    expect(redisService.incrBy).toHaveBeenCalledWith(
      'xp-today:1',
      30,
      expect.any(Number),
    );
  });

  it('cria stats quando o usuario ainda nao tem registro', async () => {
    statsRepository.findOne.mockResolvedValue(null);
    const created = { usuario_id: 2, total_points: 0 };
    statsRepository.create.mockReturnValue(created);

    await service.creditXp(2, 40);

    expect(statsRepository.create).toHaveBeenCalledWith({
      usuario_id: 2,
      total_points: 0,
    });
    expect(created.total_points).toBe(40);
    expect(statsRepository.save).toHaveBeenCalledWith(created);
  });

  it('ignora valores <= 0 (nao credita nem toca no Redis)', async () => {
    await service.creditXp(1, 0);
    await service.creditXp(1, -10);

    expect(statsRepository.findOne).not.toHaveBeenCalled();
    expect(statsRepository.save).not.toHaveBeenCalled();
    expect(redisService.incrBy).not.toHaveBeenCalled();
  });
});
