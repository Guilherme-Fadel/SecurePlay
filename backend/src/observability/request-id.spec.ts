import { Controller, Get, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { SafeExceptionFilter } from '../common/filters/safe-exception.filter';
import {
  AppLogger,
  childLoggerFactory,
  fastifyObservabilityOptions,
} from './app-logger';
import {
  clientRequestIdOf,
  currentClientRequestId,
  currentRequestId,
  genReqId,
  registerRequestId,
  REQUEST_ID_HEADER,
} from './request-id';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

@Controller('rid')
class RidController {
  @Get('eco')
  async eco() {
    await new Promise((resolve) => setTimeout(resolve, 1));
    return {
      requestId: currentRequestId(),
      clientRequestId: currentClientRequestId() ?? null,
    };
  }

  @Get('falha')
  falha() {
    new Logger('Teste').error('falha interna');
    throw new Error('quebrou');
  }
}

describe('clientRequestIdOf e genReqId', () => {
  it('aceita como id do cliente só um valor opaco', () => {
    expect(clientRequestIdOf('abc12345-XYZ_9.z')).toBe('abc12345-XYZ_9.z');
    expect(clientRequestIdOf(['abcdefgh1', 'outro'])).toBe('abcdefgh1');
  });

  it.each([
    undefined,
    '',
    'curto',
    'tem espaço e texto livre',
    'quebra\nde-linha-1234',
    'maria@escola.com',
    'x'.repeat(129),
  ])('descarta %p', (valor) => {
    expect(clientRequestIdOf(valor)).toBeUndefined();
  });

  it('genReqId sempre gera um UUID próprio', () => {
    const a = genReqId();
    const b = genReqId();
    expect(a).toMatch(UUID);
    expect(b).toMatch(UUID);
    expect(a).not.toBe(b);
  });

  it('logger de cada requisição do Fastify ganha clientRequestId só se válido', () => {
    const child = jest.fn((bindings: unknown) => bindings);
    const logger = { child } as never;
    childLoggerFactory(
      logger,
      { reqId: 'nosso' },
      {},
      {
        headers: { [REQUEST_ID_HEADER]: 'pages-abc-12345' },
      },
    );
    childLoggerFactory(
      logger,
      { reqId: 'nosso' },
      {},
      {
        headers: { [REQUEST_ID_HEADER]: 'maria@escola.com' },
      },
    );
    expect(child.mock.calls.map(([bindings]) => bindings)).toEqual([
      { reqId: 'nosso', clientRequestId: 'pages-abc-12345' },
      { reqId: 'nosso' },
    ]);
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
    expect(response.json()).toEqual({ requestId: id, clientRequestId: null });
  });

  it('id recebido não vira o id: só fica como clientRequestId', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/rid/eco',
      headers: { [REQUEST_ID_HEADER]: 'pages-abc-12345' },
    });
    const id = response.headers[REQUEST_ID_HEADER];
    expect(id).toMatch(UUID);
    expect(response.json()).toEqual({
      requestId: id,
      clientRequestId: 'pages-abc-12345',
    });
  });

  it('id recebido inválido é ignorado', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/rid/eco',
      headers: { [REQUEST_ID_HEADER]: 'texto livre' },
    });
    expect(response.json()).toEqual({
      requestId: response.headers[REQUEST_ID_HEADER],
      clientRequestId: null,
    });
  });

  it('erro 5xx traz o requestId na resposta e nas linhas JSON do log', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/rid/falha?email=maria@x.com',
      headers: { [REQUEST_ID_HEADER]: 'req-falha-0001' },
    });
    expect(response.statusCode).toBe(500);
    const requestId = response.headers[REQUEST_ID_HEADER] as string;
    expect(requestId).toMatch(UUID);
    expect(response.json()).toEqual({
      statusCode: 500,
      message: 'Erro interno do servidor',
      requestId,
    });
    const linhas = saida.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(linhas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: 'error',
          context: 'Teste',
          requestId,
          clientRequestId: 'req-falha-0001',
          message: 'falha interna',
        }),
        expect.objectContaining({
          level: 'error',
          context: 'ExceptionsHandler',
          requestId,
          clientRequestId: 'req-falha-0001',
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
