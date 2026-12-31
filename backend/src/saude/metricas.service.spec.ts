import {
  CAMPOS_TOTAIS,
  CHAVE_ERROS,
  chaveDaHora,
  chaveDoMinuto,
  MAX_ERROS,
  MAX_ROTAS_POR_LOTE,
  MetricasService,
  ROTA_EXCEDENTE,
  TTL_ERROS_SEGUNDOS,
  TTL_METRICAS_SEGUNDOS,
} from './metricas.service';
import { faixaDe } from './metricas-histograma';
import { LeituraMetricas, totaisDe } from './metricas-leitura';

/** Decodifica os argumentos do EVAL de envio em { chave: { campo: valor } }. */
function lerEnvio(chamada: unknown[]) {
  const [, chaves, args] = chamada as [string, string[], (string | number)[]];
  const n = Number(args[1]);
  const hashes: Record<string, Record<string, number>> = {};
  for (let i = 0; i < n; i++) {
    const [indice, campo, valor] = args.slice(4 + i * 3, 7 + i * 3);
    const chave = chaves[Number(indice) - 1];
    hashes[chave] = { ...hashes[chave], [String(campo)]: Number(valor) };
  }
  return {
    chaves,
    args,
    hashes,
    erros: args
      .slice(4 + n * 3)
      .map((e) => JSON.parse(String(e)) as Record<string, string>),
  };
}

const AGORA = Date.UTC(2026, 11, 7, 13, 45, 10);

describe('MetricasService (coleta)', () => {
  const montar = (eval_ = jest.fn().mockResolvedValue(1)) => ({
    eval_,
    metricas: new MetricasService({ eval: eval_ } as never),
  });

  it('acumula em memória e envia tudo em um único EVAL, com TTL de 48 h', async () => {
    const { eval_, metricas } = montar();
    metricas.registrarResposta(
      { metodo: 'GET', padrao: '/turmas/:id', status: 200, duracaoMs: 30 },
      AGORA,
    );
    metricas.registrarResposta(
      { metodo: 'GET', padrao: '/turmas/:id', status: 503, duracaoMs: 900 },
      AGORA,
    );
    metricas.registrarResposta(
      { metodo: 'POST', padrao: '/login', status: 401, duracaoMs: 10 },
      AGORA,
    );
    expect(eval_).not.toHaveBeenCalled();
    await metricas.enviar();
    expect(eval_).toHaveBeenCalledTimes(1);
    const { chaves, args, hashes } = lerEnvio(eval_.mock.calls[0] as unknown[]);
    expect(chaves).toEqual([
      chaveDoMinuto(AGORA),
      chaveDaHora(AGORA),
      CHAVE_ERROS,
    ]);
    expect(args.slice(0, 4)).toEqual([
      TTL_METRICAS_SEGUNDOS,
      expect.any(Number),
      TTL_ERROS_SEGUNDOS,
      MAX_ERROS,
    ]);
    expect(TTL_METRICAS_SEGUNDOS).toBe(48 * 3600);
    const minuto = hashes[chaveDoMinuto(AGORA)];
    expect(minuto).toEqual({
      n: 3,
      [`h${faixaDe(30)}`]: 1,
      [`h${faixaDe(900)}`]: 1,
      [`h${faixaDe(10)}`]: 1,
      ms: 940,
      max: 900,
      '5xx': 1,
      '4xx': 1,
    });
    const hora = hashes[chaveDaHora(AGORA)];
    expect(hora['r:GET /turmas/:id|n']).toBe(2);
    expect(hora['r:GET /turmas/:id|5xx']).toBe(1);
    expect(hora['r:POST /login|4xx']).toBe(1);
    expect(hora['r:GET /turmas/:id|ms']).toBe(930);
    expect(hora['r:GET /turmas/:id|max']).toBe(900);
    // Rota só aparece no hash da hora: o do minuto guarda só os totais.
    expect(Object.keys(minuto).some((c) => c.startsWith('r:'))).toBe(false);
  });

  it('pedido sem rota conta só como robô, fora dos totais, tempos e rotas', async () => {
    const { eval_, metricas } = montar();
    metricas.registrarResposta(
      { metodo: 'GET', padrao: undefined, status: 404, duracaoMs: 5 },
      AGORA,
    );
    await metricas.enviar();
    const { hashes } = lerEnvio(eval_.mock.calls[0] as unknown[]);
    expect(hashes[chaveDoMinuto(AGORA)]).toEqual({ robos: 1 });
    expect(hashes[chaveDaHora(AGORA)]).toEqual({ robos: 1 });
  });

  it('sem tráfego não toca no Redis; depois do envio o lote recomeça', async () => {
    const { eval_, metricas } = montar();
    await metricas.enviar();
    expect(eval_).not.toHaveBeenCalled();
    metricas.registrarResposta(
      { metodo: 'GET', padrao: '/a', status: 200, duracaoMs: 1 },
      AGORA,
    );
    await metricas.enviar();
    await metricas.enviar();
    expect(eval_).toHaveBeenCalledTimes(1);
  });

  it('separa minutos e horas diferentes em chaves diferentes', async () => {
    const { eval_, metricas } = montar();
    const resposta = { metodo: 'GET', padrao: '/a', status: 200, duracaoMs: 1 };
    metricas.registrarResposta(resposta, AGORA);
    metricas.registrarResposta(resposta, AGORA + 60_000);
    metricas.registrarResposta(resposta, AGORA + 3_600_000);
    await metricas.enviar();
    const { chaves } = lerEnvio(eval_.mock.calls[0] as unknown[]);
    expect(new Set(chaves).size).toBe(chaves.length);
    expect(chaves.filter((c) => c.startsWith('saude:m2:'))).toHaveLength(3);
    expect(chaves.filter((c) => c.startsWith('saude:h2:'))).toHaveLength(2);
  });

  it('falha do Redis não propaga e descarta o lote (memória não cresce)', async () => {
    const { eval_, metricas } = montar(
      jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    );
    metricas.registrarResposta(
      { metodo: 'GET', padrao: '/a', status: 200, duracaoMs: 1 },
      AGORA,
    );
    await expect(metricas.enviar()).resolves.toBeUndefined();
    await metricas.enviar();
    expect(eval_).toHaveBeenCalledTimes(1);
  });

  it('Redis lançando de forma síncrona também não propaga', async () => {
    const metricas = new MetricasService({
      eval: () => {
        throw new Error('sem cliente');
      },
    } as never);
    metricas.registrarResposta(
      { metodo: 'GET', padrao: '/a', status: 200, duracaoMs: 1 },
      AGORA,
    );
    await expect(metricas.enviar()).resolves.toBeUndefined();
  });

  it('ignora preflight e /health; limita rotas distintas por lote', async () => {
    const { eval_, metricas } = montar();
    metricas.registrarResposta(
      { metodo: 'OPTIONS', padrao: '/a', status: 204, duracaoMs: 1 },
      AGORA,
    );
    metricas.registrarResposta(
      { metodo: 'GET', padrao: '/health', status: 200, duracaoMs: 1 },
      AGORA,
    );
    await metricas.enviar();
    expect(eval_).not.toHaveBeenCalled();
    for (let i = 0; i < MAX_ROTAS_POR_LOTE + 20; i++)
      metricas.registrarResposta(
        {
          metodo: 'GET',
          padrao: `/r${'x'.repeat(i % 30)}/${String.fromCharCode(97 + (i % 26))}${Math.floor(i / 26)}x`,
          status: 200,
          duracaoMs: 1,
        },
        AGORA,
      );
    await metricas.enviar();
    const { hashes } = lerEnvio(eval_.mock.calls[0] as unknown[]);
    const rotas = new Set(
      Object.keys(hashes[chaveDaHora(AGORA)])
        .filter((c) => c.startsWith('r:'))
        .map((c) => c.slice(2, c.lastIndexOf('|'))),
    );
    expect(rotas.size).toBeLessThanOrEqual(MAX_ROTAS_POR_LOTE + 1);
    expect(rotas.has(ROTA_EXCEDENTE)).toBe(true);
  });

  it('guarda no máximo os últimos 50 erros, já sanitizados e truncados', async () => {
    const { eval_, metricas } = montar();
    for (let i = 0; i < MAX_ERROS + 5; i++)
      metricas.registrarErro(
        {
          rota: 'GET /a',
          status: 500,
          erro: `QueryFailedError ${i}${'x'.repeat(300)}`,
          requestId: 'r'.repeat(100),
        },
        new Date(AGORA),
      );
    await metricas.enviar();
    const { erros } = lerEnvio(eval_.mock.calls[0] as unknown[]);
    expect(erros).toHaveLength(MAX_ERROS);
    expect(erros[0].erro.startsWith('QueryFailedError 5')).toBe(true);
    expect(erros[0].erro.length).toBeLessThanOrEqual(120);
    expect(erros[0].requestId.length).toBeLessThanOrEqual(64);
    expect(Object.keys(erros[0]).sort()).toEqual(
      ['em', 'erro', 'requestId', 'rota', 'status'].sort(),
    );
  });
});

describe('LeituraMetricas', () => {
  it('série de 1 h: 60 pontos por minuto, terminando no minuto atual', async () => {
    const eval_ = jest
      .fn()
      .mockImplementation((_s: string, chaves: string[]) =>
        Promise.resolve(
          chaves.map((c) =>
            c === chaveDoMinuto(AGORA)
              ? CAMPOS_TOTAIS.map(
                  (campo) =>
                    ({ n: '4', '5xx': '1', ms: '400', max: '90', robos: '7' })[
                      campo
                    ] ?? null,
                )
              : CAMPOS_TOTAIS.map(() => null),
          ),
        ),
      );
    const serie = await new LeituraMetricas({ eval: eval_ } as never).serie(
      '1h',
      AGORA,
    );
    expect(serie).toHaveLength(60);
    expect(eval_).toHaveBeenCalledTimes(1);
    const ultimo = serie[59];
    expect(ultimo.inicio).toBe('2026-12-07T13:45:00.000Z');
    expect(ultimo).toMatchObject({
      requisicoes: 4,
      erros4xx: 0,
      erros5xx: 1,
      mediaMs: 100,
      maxMs: 90,
      robos: 7,
    });
    expect(serie[0].requisicoes).toBe(0);
    expect(serie[0].p50).toBeNull();
  });

  it('série de 24 h usa as chaves por hora', async () => {
    const eval_ = jest.fn().mockResolvedValue([]);
    const serie = await new LeituraMetricas({ eval: eval_ } as never).serie(
      '24h',
      AGORA,
    );
    expect(serie).toHaveLength(24);
    const chaves = (eval_.mock.calls[0] as unknown[])[1] as string[];
    expect(chaves[23]).toBe(chaveDaHora(AGORA));
    expect(chaves.every((c) => c.startsWith('saude:h2:'))).toBe(true);
  });

  it('por rota soma as 24 horas e separa totais de rotas', async () => {
    const eval_ = jest.fn().mockResolvedValue([
      [
        'n',
        '3',
        '5xx',
        '1',
        'h0',
        '3',
        'r:GET /a|n',
        '2',
        'r:GET /a|h0',
        '2',
        'r:GET /b|n',
        '1',
        'r:GET /b|5xx',
        '1',
        'r:GET /b|h0',
        '1',
      ],
      ['n', '1', 'h0', '1', 'r:GET /a|n', '1', 'r:GET /a|h0', '1'],
    ]);
    const { total, rotas } = await new LeituraMetricas({
      eval: eval_,
    } as never).porRota(AGORA);
    expect(total).toMatchObject({ requisicoes: 4, erros5xx: 1 });
    expect(rotas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rota: 'GET /a', requisicoes: 3 }),
        expect.objectContaining({
          rota: 'GET /b',
          requisicoes: 1,
          erros5xx: 1,
        }),
      ]),
    );
  });

  it('erros recentes ignoram item corrompido', async () => {
    const eval_ = jest.fn().mockResolvedValue([
      JSON.stringify({
        rota: 'GET /a',
        status: 500,
        erro: 'Error',
        requestId: 'x',
        em: '2026-12-07T10:00:00.000Z',
      }),
      '{quebrado',
      JSON.stringify({ status: 500 }),
    ]);
    const erros = await new LeituraMetricas({
      eval: eval_,
    } as never).errosRecentes();
    expect(erros).toEqual([
      {
        rota: 'GET /a',
        status: 500,
        erro: 'Error',
        requestId: 'x',
        em: '2026-12-07T10:00:00.000Z',
      },
    ]);
  });

  it('totaisDe sem amostras devolve zeros e nulos', () => {
    expect(totaisDe({})).toEqual({
      requisicoes: 0,
      erros4xx: 0,
      erros5xx: 0,
      mediaMs: null,
      p50: null,
      p95: null,
      p99: null,
      maxMs: null,
      robos: 0,
    });
  });
});
