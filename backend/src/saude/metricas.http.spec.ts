import { Controller, Get, Param } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { QueryFailedError } from 'typeorm';
import { SafeExceptionFilter } from '../common/filters/safe-exception.filter';
import { MetricasService } from './metricas.service';

jest.mock('../observability/sentry', () => ({ reportException: jest.fn() }));

@Controller('teste')
class TesteController {
  @Get('usuarios/:id')
  usuario(@Param('id') id: string) {
    return { id };
  }

  @Get('quebra/:email')
  quebra() {
    throw new QueryFailedError(
      'SELECT * FROM usuario WHERE email = ?',
      ['segredo@exemplo.com'],
      Object.assign(new Error('Duplicate entry segredo@exemplo.com'), {
        code: 'ER_DUP_ENTRY',
      }),
    );
  }
}

describe('Métricas no Fastify (hook + filtro)', () => {
  let app: NestFastifyApplication;
  let eval_: jest.Mock;
  let metricas: MetricasService;

  const subir = async (redisFalhando: boolean) => {
    eval_ = redisFalhando
      ? jest.fn().mockRejectedValue(new Error('ECONNREFUSED'))
      : jest.fn().mockResolvedValue(1);
    metricas = new MetricasService({ eval: eval_ } as never);
    const module = await Test.createTestingModule({
      controllers: [TesteController],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    metricas.registrar(app.getHttpAdapter().getInstance());
    app.useGlobalFilters(
      new SafeExceptionFilter(app.get(HttpAdapterHost).httpAdapter, (e) =>
        metricas.registrarErro(e),
      ),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  };

  afterEach(async () => {
    metricas.onModuleDestroy();
    await app.close();
  });

  it('guarda o padrão da rota e nunca a URL crua, id, token ou e-mail', async () => {
    await subir(false);
    await app.inject({ method: 'GET', url: '/teste/usuarios/987654?cpf=123' });
    await app.inject({
      method: 'GET',
      url: '/teste/quebra/segredo%40exemplo.com?token=Ab3dEf6hIj9kLm2nOp5q',
    });
    await app.inject({ method: 'GET', url: '/nao/existe/555' });
    await app.inject({ method: 'GET', url: '/health' });
    await metricas.enviar();

    expect(eval_).toHaveBeenCalledTimes(1);
    const [, chaves, args] = eval_.mock.calls[0] as [
      string,
      string[],
      unknown[],
    ];
    const tudo = JSON.stringify([chaves, args]);
    expect(tudo).toContain('GET /teste/usuarios/:id');
    expect(tudo).toContain('GET /teste/quebra/:email');
    // Endereço inexistente só soma no contador de robôs.
    expect(tudo).not.toContain('(sem rota)');
    expect(tudo).toContain('robos');
    for (const proibido of [
      '987654',
      'cpf',
      'segredo',
      'exemplo',
      'Ab3dEf6h',
      '/nao/existe',
      '/health',
      'Duplicate',
      'SELECT',
    ])
      expect(tudo).not.toContain(proibido);

    const erros = args
      .filter((a) => typeof a === 'string' && a.startsWith('{'))
      .map((a) => JSON.parse(a as string) as Record<string, unknown>);
    expect(erros).toEqual([
      expect.objectContaining({
        rota: 'GET /teste/quebra/:email',
        status: 500,
        erro: 'QueryFailedError (ER_DUP_ENTRY)',
      }),
    ]);
    expect(typeof erros[0].requestId).toBe('string');
  });

  it('Redis fora do ar: a requisição responde normalmente e nada propaga', async () => {
    await subir(true);
    const resposta = await app.inject({
      method: 'GET',
      url: '/teste/usuarios/1',
    });
    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toEqual({ id: '1' });
    const erro = await app.inject({ method: 'GET', url: '/teste/quebra/x' });
    expect(erro.statusCode).toBe(500);
    expect(erro.json()).toMatchObject({ message: 'Erro interno do servidor' });
    await expect(metricas.enviar()).resolves.toBeUndefined();
    expect(eval_).toHaveBeenCalledTimes(1);
  });
});
