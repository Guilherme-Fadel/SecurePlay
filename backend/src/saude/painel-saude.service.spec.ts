import {
  baseDoSentry,
  comPrazo,
  commitDoDeploy,
  linkDoSentry,
  MAX_ROTAS_PAINEL,
  PainelSaudeService,
} from './painel-saude.service';

const AGORA = new Date('2026-12-07T15:30:00.000Z'); // segunda, 12:30 em Brasília

function cenario(
  opcoes: { redisFalhando?: boolean; bancoFalhando?: boolean } = {},
) {
  const evalRedis = jest.fn((_script: string, chaves: string[]) => {
    if (opcoes.redisFalhando)
      return Promise.reject(new Error('connect ECONNREFUSED 10.0.0.5:6379'));
    const [primeira] = chaves;
    if (primeira.startsWith('saude:h2:')) {
      const rotas = Array.from({ length: 40 }, (_, i) => [
        `r:GET /rota${i}/:id|n`,
        String(i + 1),
        `r:GET /rota${i}/:id|h0`,
        String(i + 1),
      ]).flat();
      return Promise.resolve([['n', '820', '5xx', '2', 'h0', '820', ...rotas]]);
    }
    if (primeira === 'saude:erros')
      return Promise.resolve([
        JSON.stringify({
          rota: 'GET /turmas/:id',
          status: 500,
          erro: 'QueryFailedError:ER_DUP_ENTRY',
          requestId: '0b5c4a8e-2f1d-4d5e-9a0b-6c7d8e9f0a1b',
          em: AGORA.toISOString(),
        }),
      ]);
    if (primeira.startsWith('email:envios:'))
      return Promise.resolve([
        ['verificacao:enviado', '3', 'categoria:transacional', '3'],
        [],
      ]);
    if (primeira.startsWith('email:orcamento:'))
      return Promise.resolve(['41', '120']);
    return Promise.resolve(null);
  });
  const count = jest.fn(() =>
    opcoes.bancoFalhando
      ? Promise.reject(new Error('ER_ACCESS_DENIED for user root@10.0.0.9'))
      : Promise.resolve(7),
  );
  const query = jest.fn(() =>
    opcoes.bancoFalhando
      ? Promise.reject(new Error('timeout'))
      : Promise.resolve([{ n: '4' }]),
  );
  const dataSource = { getRepository: () => ({ count }), query };
  const health = {
    verificar: jest.fn().mockResolvedValue({
      status: opcoes.redisFalhando ? 'indisponivel' : 'ok',
      checks: {
        database: 'ok',
        redis: opcoes.redisFalhando ? 'falha' : 'ok',
      },
    }),
  };
  const agendador = {
    estado: jest.fn(() =>
      opcoes.redisFalhando
        ? Promise.reject(new Error('redis'))
        : Promise.resolve({
            habilitado: true,
            intervaloMinutos: 60,
            ultimaRodada: null,
            jobs: [],
          }),
    ),
  };
  const service = new PainelSaudeService(
    dataSource as never,
    {
      eval: evalRedis,
      ping: () =>
        opcoes.redisFalhando
          ? Promise.reject(new Error('redis'))
          : Promise.resolve(true),
    } as never,
    health as never,
    agendador as never,
  );
  return { service, evalRedis, count, query };
}

describe('PainelSaudeService', () => {
  const ambiente = { ...process.env };
  afterEach(() => {
    process.env = { ...ambiente };
  });

  it('junta serviço, requisições, erros, e-mails, filas e jobs', async () => {
    process.env.SENTRY_DSN = 'https://chave@o1.ingest.sentry.io/2';
    process.env.SENTRY_ORG_URL = 'https://minha-org.sentry.io/';
    process.env.RENDER_GIT_COMMIT = 'ABCDEF0123456789abcdef0123456789abcdef01';
    process.env.EMAIL_TOTAL_DAILY_LIMIT = '95';
    process.env.EMAIL_RESERVA_TRANSACIONAL = '30';
    process.env.EMAIL_RESPONSAVEIS_DAILY_LIMIT = '80';
    const { service } = cenario();

    const painel = await service.painel(AGORA);

    expect(painel.indisponiveis).toEqual([]);
    expect(painel.servico).toMatchObject({
      status: 'ok',
      checks: { database: 'ok', redis: 'ok' },
      commit: 'abcdef012345',
    });
    expect(painel.servico.latencia).toEqual({
      database: expect.any(Number) as number,
      redis: expect.any(Number) as number,
    });
    expect(painel.servico.uptimeSegundos).toBeGreaterThanOrEqual(0);
    expect(painel.servico.memoria.rssMb).toBeGreaterThan(0);
    expect(painel.requisicoes!.total.requisicoes).toBe(820);
    expect(painel.requisicoes!.rotas).toHaveLength(MAX_ROTAS_PAINEL);
    expect(painel.requisicoes!.rotas[0].rota).toBe('GET /rota39/:id');
    expect(painel.erros!.sentry).toBe(true);
    expect(painel.erros!.itens[0].sentryUrl).toBe(
      'https://minha-org.sentry.io/issues/?query=request_id%3A0b5c4a8e-2f1d-4d5e-9a0b-6c7d8e9f0a1b',
    );
    expect(painel.emails!.orcamento).toEqual({
      usados: 41,
      limite: 95,
      reservaTransacional: 30,
      tetoResumos: 65,
    });
    // A cota dos responsáveis conta reservas além do limite; o painel não passa do teto.
    expect(painel.emails!.responsaveis).toEqual({ usados: 80, limite: 80 });
    expect(painel.emails!.porCategoria.transacional).toBe(3);
    expect(painel.filas).toEqual({
      confirmacoesResponsaveis: 7,
      resumosResponsaveis: { periodo: '2026-11-30', pendentes: 7 },
      relatoriosProfessores: { periodo: '2026-11-30', pendentes: 4 },
      relatoriosEscolas: { periodo: '2026-11', pendentes: 4 },
    });
    expect(painel.jobs!.habilitado).toBe(true);
  });

  it('Redis fora: serviço responde e só os blocos do Redis ficam indisponíveis', async () => {
    const { service } = cenario({ redisFalhando: true });

    const painel = await service.painel(AGORA);

    expect(painel.servico.checks.redis).toBe('falha');
    expect(painel.indisponiveis.sort()).toEqual(
      ['emails', 'erros', 'jobs', 'requisicoes'].sort(),
    );
    expect(painel.filas).not.toBeNull();
    // Nenhuma mensagem do driver (host, porta, usuário) chega à resposta.
    expect(JSON.stringify(painel)).not.toMatch(/ECONNREFUSED|10\.0\.0/);
  });

  it('banco fora: só as filas ficam indisponíveis, sem mensagem do driver', async () => {
    const { service } = cenario({ bancoFalhando: true });

    const painel = await service.painel(AGORA);

    expect(painel.indisponiveis).toEqual(['filas']);
    expect(JSON.stringify(painel)).not.toMatch(/ER_ACCESS|root@/);
  });

  it('período ainda não liberado não conta pendentes', async () => {
    // 1º/12 às 06:00 em Brasília: o relatório mensal só sai às 08:00.
    const { service, query } = cenario();

    const painel = await service.painel(new Date('2026-12-01T09:00:00.000Z'));

    expect(painel.filas!.relatoriosEscolas).toEqual({
      periodo: null,
      pendentes: 0,
    });
    expect(painel.filas!.relatoriosProfessores.periodo).toBe('2026-11-23');
    const contagens = (query.mock.calls as unknown[][]).filter(
      ([sql]) => sql !== 'SELECT 1',
    );
    expect(contagens).toHaveLength(1);
  });

  it('série: 60 pontos em 1 h; Redis fora devolve vazio marcado', async () => {
    const ok = cenario();
    const serie = await ok.service.serie('1h', AGORA.getTime());
    expect(serie.pontos).toHaveLength(60);
    expect(serie.indisponivel).toBe(false);

    const fora = cenario({ redisFalhando: true });
    expect(await fora.service.serie('24h', AGORA.getTime())).toEqual({
      janela: '24h',
      pontos: [],
      indisponivel: true,
    });
  });
});

describe('auxiliares do painel', () => {
  it('commit: só hex, curto; outra coisa vira null', () => {
    expect(commitDoDeploy('0123456789abcdef0123')).toBe('0123456789ab');
    expect(commitDoDeploy(undefined)).toBeNull();
    expect(commitDoDeploy('main; rm -rf /')).toBeNull();
  });

  it('Sentry: link só com DSN e URL https sem credenciais', () => {
    expect(
      baseDoSentry({ SENTRY_ORG_URL: 'https://org.sentry.io' }),
    ).toBeNull();
    const dsn = 'https://k@o1.ingest.sentry.io/2';
    expect(baseDoSentry({ SENTRY_DSN: dsn })).toBeNull();
    expect(
      baseDoSentry({ SENTRY_DSN: dsn, SENTRY_ORG_URL: 'http://org.sentry.io' }),
    ).toBeNull();
    expect(
      baseDoSentry({
        SENTRY_DSN: dsn,
        SENTRY_ORG_URL: 'https://u:p@org.sentry.io',
      }),
    ).toBeNull();
    expect(
      baseDoSentry({ SENTRY_DSN: dsn, SENTRY_ORG_URL: 'nao é url' }),
    ).toBeNull();
    const base = baseDoSentry({
      SENTRY_DSN: dsn,
      SENTRY_ORG_URL: 'https://sentry.exemplo.com/organizations/escola//',
    });
    expect(base).toBe(
      'https://sentry.exemplo.com/organizations/escola/issues/',
    );
    expect(linkDoSentry(base, undefined)).toBeNull();
    expect(linkDoSentry(base, 'id com espaço&x=1')).toBeNull();
    expect(linkDoSentry(null, 'abc')).toBeNull();
  });

  it('comPrazo: falha ou demora vira null, nunca rejeita', async () => {
    expect(await comPrazo(() => Promise.resolve(1))).toBe(1);
    expect(await comPrazo(() => Promise.reject(new Error('x')))).toBeNull();
    expect(
      await comPrazo(() => new Promise<number>(() => undefined), 10),
    ).toBeNull();
  });
});
