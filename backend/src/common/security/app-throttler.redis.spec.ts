import { Controller, Get, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { SkipThrottle, Throttle, ThrottlerModule } from '@nestjs/throttler';
import Redis from 'ioredis';
import { RedisThrottlerStorage } from '../../redis/redis-throttler.storage';
import { AppThrottlerGuard } from './app-throttler.guard';

/** Só roda com SAUDE_REDIS_URL apontando para um Redis descartável (apaga `throttle:*`). */
const url = process.env.SAUDE_REDIS_URL;
const comRedis = url ? describe : describe.skip;

@Controller()
class RotasDeTeste {
  @Get('comum')
  comum() {
    return 'ok';
  }
  @Throttle({ long: { limit: 1, ttl: 60_000 } })
  @Get('restrita')
  restrita() {
    return 'ok';
  }
  @SkipThrottle({ short: true, medium: true, long: true })
  @Get('livre')
  livre() {
    return 'ok';
  }
}

comRedis('AppThrottlerGuard com um só EVAL por requisição', () => {
  let app: INestApplication & NestFastifyApplication;
  let cliente: Redis;
  const idas = jest.fn();

  beforeAll(async () => {
    cliente = new Redis(url!);
    const storage = new RedisThrottlerStorage({
      eval: (script: string, chaves: string[], args: (string | number)[]) => {
        idas();
        return cliente.eval(script, chaves.length, ...chaves, ...args);
      },
    } as never);
    const modulo = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot({
          storage,
          throttlers: [
            { name: 'short', ttl: 5000, limit: 3 },
            { name: 'medium', ttl: 10_000, limit: 50 },
            { name: 'long', ttl: 60_000, limit: 200 },
          ],
        }),
      ],
      controllers: [RotasDeTeste],
      providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
    }).compile();
    app = modulo.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
  });
  beforeEach(async () => {
    const chaves = await cliente.keys('throttle:*');
    if (chaves.length) await cliente.del(...chaves);
    idas.mockClear();
  });
  afterAll(async () => {
    await app.close();
    await cliente.quit();
  });

  const pedir = (rota: string) => app.inject({ method: 'GET', url: rota });

  it('conta os três limites em uma ida e devolve os cabeçalhos de cada um', async () => {
    const r = await pedir('/comum');
    expect(r.statusCode).toBe(200);
    expect(idas).toHaveBeenCalledTimes(1);
    expect(r.headers).toMatchObject({
      'x-ratelimit-remaining-short': '2',
      'x-ratelimit-remaining-medium': '49',
      'x-ratelimit-remaining-long': '199',
    });
  });

  it('bloqueia no limite curto, e o pedido recusado não conta nos outros', async () => {
    for (let i = 0; i < 3; i++)
      expect((await pedir('/comum')).statusCode).toBe(200);
    for (let i = 0; i < 4; i++) {
      const recusado = await pedir('/comum');
      expect(recusado.statusCode).toBe(429);
      expect(recusado.headers['retry-after-short']).toBeDefined();
    }
    const [medio] = await cliente.keys('throttle:medium:*');
    expect(await cliente.get(medio)).toBe('3');
  });

  it('respeita @Throttle e @SkipThrottle da rota', async () => {
    expect((await pedir('/restrita')).statusCode).toBe(200);
    expect((await pedir('/restrita')).statusCode).toBe(429);
    idas.mockClear();
    for (let i = 0; i < 5; i++)
      expect((await pedir('/livre')).statusCode).toBe(200);
    expect(idas).not.toHaveBeenCalled();
  });
});
