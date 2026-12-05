import { Controller, Get, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { SafeExceptionFilter } from '../common/filters/safe-exception.filter';
import { AppLogger, fastifyObservabilityOptions } from './app-logger';
import {
  currentRequestId,
  genReqId,
  registerRequestId,
  REQUEST_ID_HEADER,
  resolveRequestId,
} from './request-id';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

@Controller('rid')
class RidController {
  @Get('eco')
  async eco() {
    await new Promise((resolve) => setTimeout(resolve, 1));
    return { requestId: currentRequestId() };
  }

  @Get('falha')
  falha() {
    new Logger('Teste').error('falha interna');
    throw new Error('quebrou');
  }
}

describe('resolveRequestId', () => {
  it('aceita um id opaco recebido', () => {
    expect(resolveRequestId('abc12345-XYZ_9.z')).toBe('abc12345-XYZ_9.z');
    expect(resolveRequestId(['abcdefgh1', 'outro'])).toBe('abcdefgh1');
  });

  it.each([
    undefined,
    '',
    'curto',
    'tem espaço e texto livre',
    'quebra\nde-linha-1234',
    'maria@escola.com',
    'x'.repeat(129),
  ])('gera UUID novo para %p', (valor) => {
    expect(resolveRequestId(valor)).toMatch(UUID);
  });

  it('genReqId lê o cabeçalho x-request-id', () => {
    expect(genReqId({ headers: { [REQUEST_ID_HEADER]: 'req-12345678' } })).toBe(
      'req-12345678',
    );
    expect(genReqId({ headers: {} })).toMatch(UUID);
  });
});

describe('request id no Fastify', () => {
  let app: NestFastifyApplication;
  let saida: string[];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [RidController],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({
        ...fastifyObservabilityOptions(),
        logger: false,
      }),
      { logger: false },
    );
    registerRequestId(app.getHttpAdapter().getInstance());
    app.useGlobalFilters(
      new SafeExceptionFilter(app.get(HttpAdapterHost).httpAdapter),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    saida = [];
    Logger.overrideLogger(new AppLogger(true));
    jest.spyOn(process.stdout, 'write').mockImplementation((linha) => {
      saida.push(String(linha));
      return true;
    });
    jest.spyOn(process.stderr, 'write').mockImplementation((linha) => {
      saida.push(String(linha));
      return true;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Logger.overrideLogger(false);
  });

  it('devolve o id no cabeçalho e o mantém no contexto assíncrono', async () => {
    const response = await app.inject({ method: 'GET', url: '/rid/eco' });
    const id = response.headers[REQUEST_ID_HEADER];
    expect(id).toMatch(UUID);
    expect(response.json()).toEqual({ requestId: id });
  });

  it('propaga um id recebido válido', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/rid/eco',
      headers: { [REQUEST_ID_HEADER]: 'pages-abc-12345' },
    });
    expect(response.headers[REQUEST_ID_HEADER]).toBe('pages-abc-12345');
  });

  it('erro 5xx traz o requestId na resposta e nas linhas JSON do log', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/rid/falha?email=maria@x.com',
      headers: { [REQUEST_ID_HEADER]: 'req-falha-0001' },
    });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      statusCode: 500,
      message: 'Erro interno do servidor',
      requestId: 'req-falha-0001',
    });
    const linhas = saida.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(linhas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: 'error',
          context: 'Teste',
          requestId: 'req-falha-0001',
          message: 'falha interna',
        }),
        expect.objectContaining({
          level: 'error',
          context: 'ExceptionsHandler',
          requestId: 'req-falha-0001',
          message: 'Error 500 em GET /rid/falha',
        }),
      ]),
    );
    expect(saida.join('')).not.toContain('maria');
    expect(
      saida.every((l) => l.endsWith('\n') && !l.slice(0, -1).includes('\n')),
    ).toBe(true);
  });
});
