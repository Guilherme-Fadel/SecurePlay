import {
  limitesDeRequisicao,
  MAX_JANELAS,
  MemoriaThrottlerStorage,
} from './memoria-throttler.storage';

const pedido = (throttlerName: string, limit: number, ttl = 1000) => ({
  key: 'rota-ip',
  ttl,
  limit,
  blockDuration: ttl,
  throttlerName,
});

describe('MemoriaThrottlerStorage', () => {
  let agora = 0;
  const montar = () => {
    agora = 1_000_000;
    return new MemoriaThrottlerStorage(() => agora);
  };

  it('conta na janela, bloqueia ao passar do limite e libera depois', async () => {
    const limites = montar();
    const usar = async () =>
      (await limites.incrementarVarios([pedido('short', 2)]))[0];
    expect(await usar()).toMatchObject({ totalHits: 1, isBlocked: false });
    agora += 300;
    expect(await usar()).toMatchObject({ totalHits: 2, isBlocked: false });
    expect(await usar()).toMatchObject({
      isBlocked: true,
      timeToBlockExpire: 1,
    });
    agora += 900; // a janela acabou, o bloqueio ainda não
    expect((await usar()).isBlocked).toBe(true);
    agora += 200;
    expect(await usar()).toMatchObject({ totalHits: 1, isBlocked: false });
  });

  it('para no primeiro bloqueado: o recusado não conta nos outros limites', async () => {
    const limites = montar();
    const pedidos = [pedido('short', 1), pedido('long', 100, 60_000)];
    await limites.incrementarVarios(pedidos);
    for (let i = 0; i < 5; i++)
      expect(await limites.incrementarVarios(pedidos)).toHaveLength(1);
    agora += 2000;
    expect((await limites.incrementarVarios(pedidos))[1].totalHits).toBe(2);
  });

  it('apaga janelas vencidas e nunca passa do teto', async () => {
    const limites = montar();
    const usar = (key: string) =>
      limites.incrementarVarios([{ ...pedido('short', 5), key }]);
    for (let i = 0; i < MAX_JANELAS + 10; i++) await usar(`k${i}`);
    expect(limites.tamanho).toBeLessThanOrEqual(MAX_JANELAS);
    agora += 61_000;
    await usar('nova');
    expect(limites.tamanho).toBe(1);
  });

  it('usa o Redis só com LIMITES_NO_REDIS=true', () => {
    const redis = {} as never;
    expect(limitesDeRequisicao(redis, {})).toBeInstanceOf(
      MemoriaThrottlerStorage,
    );
    expect(limitesDeRequisicao(redis, { LIMITES_NO_REDIS: 'true' })).toBe(
      redis,
    );
  });
});
