import { Controller, Get } from '@nestjs/common';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { LimiteSemRota, registrarLimiteSemRota } from './limite-sem-rota';

@Controller('teste')
class TesteController {
  @Get('ok')
  ok() {
    return { ok: true };
  }
}

describe('LimiteSemRota', () => {
  it('conta por IP, corta acima do teto e zera quando a janela vira', () => {
    const limite = new LimiteSemRota(2, 1000, 100, 0);
    expect(limite.permitir('1.1.1.1', 10)).toBe(true);
    expect(limite.permitir('1.1.1.1', 20)).toBe(true);
    expect(limite.permitir('1.1.1.1', 30)).toBe(false);
    expect(limite.permitir('2.2.2.2', 40)).toBe(true);
    expect(limite.segundosAteVirar(500)).toBe(1);
    expect(limite.permitir('1.1.1.1', 1000)).toBe(true);
  });

  it('não cresce além do máximo de IPs', () => {
    const limite = new LimiteSemRota(5, 60_000, 2, 0);
    expect(limite.permitir('a', 1)).toBe(true);
    expect(limite.permitir('b', 1)).toBe(true);
    expect(limite.permitir('c', 1)).toBe(false);
    expect(limite.permitir('a', 1)).toBe(true);
  });
});

describe('registrarLimiteSemRota no Fastify', () => {
  let app: NestFastifyApplication;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [TesteController],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    registrarLimiteSemRota(
      app.getHttpAdapter().getInstance(),
      new LimiteSemRota(3),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(() => app.close());

  it('dá 429 depois do teto em endereços inexistentes e não mexe nas rotas reais', async () => {
    const codigos: number[] = [];
    for (const url of [
      '/.env',
      '/wp-login.php',
      '/config.js',
      '/v3/api-docs',
      '/.git/config',
    ])
      codigos.push((await app.inject({ method: 'GET', url })).statusCode);
    expect(codigos).toEqual([404, 404, 404, 429, 429]);

    const bloqueado = await app.inject({ method: 'GET', url: '/.env' });
    expect(bloqueado.headers['retry-after']).toBeDefined();

    for (let i = 0; i < 10; i += 1)
      expect(
        (await app.inject({ method: 'GET', url: '/teste/ok' })).statusCode,
      ).toBe(200);
  });

  it('preflight OPTIONS não entra na conta', async () => {
    for (let i = 0; i < 5; i += 1)
      await app.inject({ method: 'OPTIONS', url: '/qualquer' });
    expect((await app.inject({ method: 'GET', url: '/.env' })).statusCode).toBe(
      404,
    );
  });
});
