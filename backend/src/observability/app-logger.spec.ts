import fastify from 'fastify';
import {
  AppLogger,
  fastifyObservabilityOptions,
  jsonLogsEnabled,
} from './app-logger';
import { registerRequestId, runWithRequestId } from './request-id';

describe('AppLogger', () => {
  let saida: string[];

  beforeEach(() => {
    saida = [];
    const coletar = (linha: string | Uint8Array) => {
      saida.push(String(linha));
      return true;
    };
    jest.spyOn(process.stdout, 'write').mockImplementation(coletar);
    jest.spyOn(process.stderr, 'write').mockImplementation(coletar);
  });

  afterEach(() => jest.restoreAllMocks());

  it('JSON: uma linha por evento com nível, contexto, requestId e mensagem', () => {
    const logger = new AppLogger(true);
    runWithRequestId('req-json-0001', () =>
      logger.warn('limite atingido', 'Auth'),
    );
    logger.log('sem requisição', 'Boot');

    expect(saida).toHaveLength(2);
    expect(saida.every((l) => l.endsWith('\n'))).toBe(true);
    const [comId, semId] = saida.map(
      (l) => JSON.parse(l) as Record<string, unknown>,
    );
    expect(comId).toEqual({
      time: expect.any(String) as unknown,
      level: 'warn',
      context: 'Auth',
      requestId: 'req-json-0001',
      message: 'limite atingido',
    });
    expect(semId).not.toHaveProperty('requestId');
  });

  it('JSON não quebra com objeto circular', () => {
    const circular: Record<string, unknown> = {};
    circular.eu = circular;
    new AppLogger(true).log(circular, 'X');
    expect(() => {
      JSON.parse(saida[0]);
    }).not.toThrow();
  });

  it('texto legível em desenvolvimento, com o início do requestId', () => {
    const logger = new AppLogger(false);
    runWithRequestId('abcdef12-3456', () => logger.log('pronto', 'Boot'));
    expect(saida.join('')).toMatch(/\[Boot\].*\[abcdef12\].*pronto/);
    expect(saida.join('')).not.toMatch(/^\{/);
  });

  it('jsonLogsEnabled segue LOG_FORMAT e cai em NODE_ENV', () => {
    expect(jsonLogsEnabled({ NODE_ENV: 'production' })).toBe(true);
    expect(jsonLogsEnabled({ NODE_ENV: 'development' })).toBe(false);
    expect(
      jsonLogsEnabled({ NODE_ENV: 'production', LOG_FORMAT: 'text' }),
    ).toBe(false);
    expect(jsonLogsEnabled({ LOG_FORMAT: 'json' })).toBe(true);
  });
});

describe('fastifyObservabilityOptions', () => {
  it('linhas do Fastify em JSON com requestId próprio, clientRequestId e sem query nem cabeçalhos', async () => {
    const linhas: string[] = [];
    const opcoes = fastifyObservabilityOptions();
    const app = fastify({
      ...opcoes,
      logger: {
        ...opcoes.logger,
        stream: { write: (linha: string) => linhas.push(linha) },
      },
    });
    registerRequestId(app);
    app.get('/x', () => ({ ok: true }));
    await app.ready();

    const response = await app.inject({
      url: '/x?email=maria@x.com',
      headers: {
        'x-request-id': 'req-fastify-01',
        authorization: 'Bearer segredo',
        cookie: 'token=segredo',
      },
    });
    await app.close();

    const requestId = response.headers['x-request-id'];
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    const eventos = linhas.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(eventos).toHaveLength(2);
    for (const evento of eventos)
      expect(evento).toMatchObject({
        requestId,
        clientRequestId: 'req-fastify-01',
      });
    expect(eventos[0]).toMatchObject({
      level: 'info',
      message: 'incoming request',
      req: { method: 'GET', url: '/x' },
    });
    expect(eventos[0]).not.toHaveProperty('hostname');
    expect(linhas.join('')).not.toMatch(/maria|segredo/);
  });
});
