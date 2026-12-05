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
