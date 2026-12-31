import Redis from 'ioredis';
import { RedisService } from '../redis/redis.service';
import {
  CHAVE_ERROS,
  chaveDaHora,
  chaveDoMinuto,
  MAX_ERROS,
  MetricasService,
  TTL_METRICAS_SEGUNDOS,
} from './metricas.service';
import { LeituraMetricas } from './metricas-leitura';

/**
 * Scripts Lua contra um Redis de verdade. Só roda com SAUDE_REDIS_URL apontando
 * para uma instância descartável (o teste apaga as chaves `saude:*`), ex.:
 * `redis-server --port 6391 --save '' &` e SAUDE_REDIS_URL=redis://127.0.0.1:6391.
 */
const url = process.env.SAUDE_REDIS_URL;
const comRedis = url ? describe : describe.skip;

comRedis('Métricas de saúde no Redis real', () => {
  let redis: RedisService;
  let cliente: Redis;
  const AGORA = Date.UTC(2026, 11, 7, 13, 45, 10);

  beforeAll(() => {
    redis = new RedisService({
      get: (k: string) => (k === 'REDIS_URL' ? url : undefined),
    } as never);
    redis.onModuleInit();
    cliente = new Redis(url!);
  });
  beforeEach(async () => {
    const chaves = await cliente.keys('saude:*');
    if (chaves.length) await cliente.del(...chaves);
  });
  afterAll(async () => {
    redis.onModuleDestroy();
    await cliente.quit();
  });

  it('envia em lote, expira em 48 h e lê série, rotas e erros', async () => {
    const metricas = new MetricasService(redis);
    for (let i = 0; i < 100; i++)
      metricas.registrarResposta(
        {
          metodo: 'GET',
          padrao: i % 10 === 0 ? '/lento/:id' : '/rapido',
          status: i === 0 ? 500 : 200,
          duracaoMs: i % 10 === 0 ? 1000 : 20,
        },
        AGORA,
      );
    for (let i = 0; i < MAX_ERROS + 10; i++)
      metricas.registrarErro(
        { rota: 'GET /lento/:id', status: 500, erro: `Erro${i}` },
        new Date(AGORA),
      );
    await metricas.enviar();

    const ttl = await cliente.ttl(chaveDoMinuto(AGORA));
    expect(ttl).toBeGreaterThan(TTL_METRICAS_SEGUNDOS - 10);
    expect(ttl).toBeLessThanOrEqual(TTL_METRICAS_SEGUNDOS);
    expect(await cliente.ttl(chaveDaHora(AGORA))).toBeGreaterThan(0);
    expect(await cliente.llen(CHAVE_ERROS)).toBe(MAX_ERROS);

    const leitura = new LeituraMetricas(redis);
    const serie = await leitura.serie('1h', AGORA);
    expect(serie[59]).toMatchObject({ requisicoes: 100, erros5xx: 1 });
    expect(serie[59].p50).toBeLessThanOrEqual(25);
    expect(serie[59].p95).toBeGreaterThan(800);
    const { total, rotas } = await leitura.porRota(AGORA);
    expect(total.requisicoes).toBe(100);
    expect(rotas.find((r) => r.rota === 'GET /lento/:id')).toMatchObject({
      requisicoes: 10,
      erros5xx: 1,
    });
    const erros = await leitura.errosRecentes();
    expect(erros).toHaveLength(MAX_ERROS);
    expect(erros[0].erro).toBe(`Erro${MAX_ERROS + 9}`);

    // Segundo lote soma no mesmo hash, sem recriar o TTL infinito.
    metricas.registrarResposta(
      { metodo: 'GET', padrao: '/rapido', status: 200, duracaoMs: 5 },
      AGORA,
    );
    await metricas.enviar();
    const depois = (await leitura.serie('1h', AGORA))[59];
    expect(depois.requisicoes).toBe(101);
    // O maior tempo é o máximo entre os lotes, não a soma.
    expect(depois.maxMs).toBe(1000);
    expect(depois.mediaMs).toBe(117);
  });
});
