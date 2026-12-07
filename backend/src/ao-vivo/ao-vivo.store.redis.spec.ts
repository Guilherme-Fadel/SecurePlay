import { randomInt, randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../redis/redis.service';
import { RedisSalaAoVivoStore } from './ao-vivo.store';
import type { SalaEstado } from './ao-vivo.tipos';

/** Contra um Redis real: `RUN_AO_VIVO_REDIS=1 AO_VIVO_REDIS_URL=redis://127.0.0.1:6379/15`. */
const comRedis =
  process.env.RUN_AO_VIVO_REDIS === '1' ? describe : describe.skip;

comRedis('RedisSalaAoVivoStore — Redis real', () => {
  let redis: RedisService;
  let store: RedisSalaAoVivoStore;
  let sala: string;

  beforeAll(async () => {
    redis = new RedisService(
      new ConfigService({
        REDIS_URL: process.env.AO_VIVO_REDIS_URL ?? 'redis://127.0.0.1:6379/15',
      }),
    );
    redis.onModuleInit();
    await redis.get('fixture-ready');
    store = new RedisSalaAoVivoStore(redis);
  });
  beforeEach(() => {
    sala = randomUUID();
  });
  afterAll(() => redis?.onModuleDestroy());

  it('código e turma: reserva única, só o dono libera, TTL aplicado', async () => {
    const codigo = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const turma = randomInt(1_000_000, 2_000_000);
    expect(await store.reservarCodigo(codigo, sala, 60)).toBe(true);
    expect(await store.reservarCodigo(codigo, 'outra', 60)).toBe(false);
    expect(await store.salaDoCodigo(codigo)).toBe(sala);
    await store.liberarCodigo(codigo, 'outra');
    expect(await store.salaDoCodigo(codigo)).toBe(sala);
    await store.liberarCodigo(codigo, sala);
    expect(await store.salaDoCodigo(codigo)).toBeNull();
    expect(await store.reservarTurma(turma, sala, 60)).toBeNull();
    expect(await store.reservarTurma(turma, 'outra', 60)).toBe(sala);
    expect(await store.salaDaTurma(turma)).toBe(sala);
    await store.liberarTurma(turma, sala);
    expect(await store.salaDaTurma(turma)).toBeNull();
  });

  it('salva e lê a sala com TTL', async () => {
    await store.salvar({ id: sala, fase: 'lobby' } as SalaEstado, 30);
    expect(await store.ler(sala)).toEqual({ id: sala, fase: 'lobby' });
    const ttl = (await redis.eval(
      "return redis.call('TTL', KEYS[1])",
      [`aovivo:sala:${sala}`],
      [],
    )) as number;
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(30);
  });

  it('entrada atômica: 60 de 80 simultâneos, sem duplicar; removido não volta', async () => {
    const resultados = await Promise.all(
      Array.from({ length: 80 }, (_, i) =>
        store.entrar(
          sala,
          { usuarioId: i + 1, apelido: `Apelido|${i + 1}` },
          60,
          60,
        ),
      ),
    );
    expect(resultados.filter((r) => r === 'novo')).toHaveLength(60);
    expect(resultados.filter((r) => r === 'cheia')).toHaveLength(20);
    const lista = await store.participantes(sala);
    expect(lista).toHaveLength(60);
    expect(lista.map((p) => p.entrada)).toEqual(
      Array.from({ length: 60 }, (_, i) => i + 1),
    );
    expect(lista[0].apelido).toMatch(/^Apelido\|\d+$/);
    const primeiro = lista[0].usuarioId;
    expect(
      await store.entrar(sala, { usuarioId: primeiro, apelido: 'x' }, 60, 60),
    ).toBe('ja');
    expect(await store.remover(sala, primeiro, 60)).toBe(true);
    expect(await store.remover(sala, 999, 60)).toBe(false);
    expect(
      await store.entrar(sala, { usuarioId: primeiro, apelido: 'x' }, 60, 60),
    ).toBe('removido');
    // A vaga do removido libera lugar para outro.
    expect(
      await store.entrar(sala, { usuarioId: 500, apelido: 'y' }, 60, 60),
    ).toBe('novo');
    expect(
      (await store.participantes(sala)).find((p) => p.usuarioId === primeiro)
        ?.removido,
    ).toBe(true);
  });

  it('uma resposta por aluno por pergunta, mesmo com envios simultâneos', async () => {
    const gravou = await Promise.all(
      [0, 1, 2, 1].map((alternativa, i) =>
        store.responder(
          sala,
          0,
          { usuarioId: 7, alternativa, decorridoMs: i * 10 },
          60,
        ),
      ),
    );
    expect(gravou.filter(Boolean)).toHaveLength(1);
    expect(await store.respostas(sala, 0)).toHaveLength(1);
    await store.responder(
      sala,
      0,
      { usuarioId: 8, alternativa: 2, decorridoMs: 1234 },
      60,
    );
    expect(await store.respostas(sala, 0)).toContainEqual({
      usuarioId: 8,
      alternativa: 2,
      decorridoMs: 1234,
    });
    await store.encerrarDados(sala, 1, 30);
    expect(await store.respostas(sala, 0)).toEqual([]);
  });

  it('10 tentativas de código por minuto', async () => {
    const usuario = randomInt(1_000_000, 2_000_000);
    const permitidas: boolean[] = [];
    for (let i = 0; i < 12; i++)
      permitidas.push(await store.tentativaPermitida(usuario));
    expect(permitidas.filter(Boolean)).toHaveLength(10);
    await redis.del(`aovivo:tentativas:${usuario}`);
  });
});
