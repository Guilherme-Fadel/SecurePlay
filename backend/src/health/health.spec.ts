import { Logger } from '@nestjs/common';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { RedisService } from '../redis/redis.service';
import { HealthController } from './health.controller';
import { comTimeout, HealthService } from './health.service';

describe('comTimeout', () => {
  it('resolve false quando a verificação passa do prazo ou rejeita', async () => {
    await expect(comTimeout(() => new Promise(() => {}), 10)).resolves.toBe(
      false,
    );
    await expect(
      comTimeout(() => Promise.reject(new Error('host 10.0.0.1')), 10),
    ).resolves.toBe(false);
    await expect(comTimeout(() => Promise.resolve(true), 10)).resolves.toBe(
      true,
    );
  });
});

describe('HealthService: cache e check único em voo', () => {
  const montar = () => {
    const dataSource = { query: jest.fn().mockResolvedValue([{ 1: 1 }]) };
    const redis = { ping: jest.fn().mockResolvedValue(true) };
    const service = new HealthService(
      dataSource as never,
      redis as never,
      50,
      2000,
    );
    return { service, dataSource, redis };
  };

  afterEach(() => jest.restoreAllMocks());

  it('reaproveita o resultado por 2 s e consulta de novo depois', async () => {
    const { service, dataSource, redis } = montar();
    const agora = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await service.verificar();
    agora.mockReturnValue(1_001_999);
    await expect(service.verificar()).resolves.toMatchObject({
      status: 'ok',
    });
    expect(dataSource.query).toHaveBeenCalledTimes(1);
    expect(redis.ping).toHaveBeenCalledTimes(1);
    agora.mockReturnValue(1_002_000);
    await service.verificar();
    expect(dataSource.query).toHaveBeenCalledTimes(2);
  });

  it('chamadas simultâneas compartilham um único check', async () => {
    const { service, dataSource, redis } = montar();
    let liberar!: (valor: unknown) => void;
    dataSource.query.mockReturnValue(
      new Promise((resolve) => (liberar = resolve)),
    );
    const pendentes = Array.from({ length: 20 }, () => service.verificar());
    liberar([{ 1: 1 }]);
    const resultados = await Promise.all(pendentes);
    expect(new Set(resultados).size).toBe(1);
    expect(dataSource.query).toHaveBeenCalledTimes(1);
    expect(redis.ping).toHaveBeenCalledTimes(1);
  });

  it('falha também fica em cache pelo mesmo prazo e continua indisponível', async () => {
    const { service, dataSource } = montar();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    dataSource.query.mockRejectedValue(new Error('down'));
    await expect(service.verificar()).resolves.toMatchObject({
      status: 'indisponivel',
    });
    dataSource.query.mockResolvedValue([{ 1: 1 }]);
    await expect(service.verificar()).resolves.toMatchObject({
      status: 'indisponivel',
    });
    expect(dataSource.query).toHaveBeenCalledTimes(1);
  });
});

describe('GET /health', () => {
  let app: NestFastifyApplication;
  const dataSource = { query: jest.fn() };
  const redis = { ping: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        { provide: 'DATA_SOURCE', useValue: dataSource },
        { provide: RedisService, useValue: redis },
        { provide: 'HEALTH_TIMEOUT_MS', useValue: 50 },
        // Sem cache aqui: cada teste HTTP vê o estado que montou.
        { provide: 'HEALTH_CACHE_MS', useValue: 0 },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('200 quando banco e Redis respondem', async () => {
    dataSource.query.mockResolvedValue([{ 1: 1 }]);
    redis.ping.mockResolvedValue(true);

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      status: 'ok',
      checks: { database: 'ok', redis: 'ok' },
    });
    expect(dataSource.query).toHaveBeenCalledWith('SELECT 1');
  });

  it('503 sem detalhes internos quando uma dependência falha ou trava', async () => {
    dataSource.query.mockRejectedValue(
      new Error('connect ETIMEDOUT mysql-secreto.aivencloud.com:12345'),
    );
    redis.ping.mockReturnValue(new Promise(() => {}));

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: 'indisponivel',
      checks: { database: 'falha', redis: 'falha' },
    });
    expect(response.body).not.toContain('aivencloud');
  });
});
