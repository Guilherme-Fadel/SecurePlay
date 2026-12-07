import { ServiceUnavailableException } from '@nestjs/common';
import { EmailService } from './email.service';
import {
  limiteTotalDiario,
  OrcamentoEmailEsgotado,
  reservaTransacional,
  SCRIPT_CONSUMIR_ORCAMENTO,
  tetoDaCategoria,
} from './email-orcamento';
import type { RedisService } from '../redis/redis.service';

/** Redis em memória com a mesma semântica do script de consumo (ler, comparar, incrementar). */
function redisFalso() {
  const valores = new Map<string, number>();
  const redis = {
    valores,
    get: jest.fn((chave: string) =>
      Promise.resolve(valores.has(chave) ? String(valores.get(chave)) : null),
    ),
    eval: jest.fn(
      (script: string, [chave]: string[], [teto]: (string | number)[]) => {
        // Outros scripts (estatísticas do painel de saúde) não mexem no orçamento.
        if (script !== SCRIPT_CONSUMIR_ORCAMENTO) return Promise.resolve(1);
        const usados = valores.get(chave) ?? 0;
        if (usados >= Number(teto)) return Promise.resolve(-1);
        valores.set(chave, usados + 1);
        return Promise.resolve(usados + 1);
      },
    ),
  };
  return redis;
}

const conteudo = {
  subject: 'Assunto',
  text: 'texto',
  content: {
    preheader: 'p',
    eyebrow: 'e',
    title: 't',
    highlight: 'h',
    paragraphs: ['a'],
    action: { label: 'Abrir', url: 'https://secureplaybr.com/admin' },
    safety: 's',
  },
};

describe('Orçamento diário global de e-mails', () => {
  const ambiente = { ...process.env };
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env.RESEND_API_KEY = 'fixture-not-a-real-key';
    process.env.EMAIL_FROM = 'fixture@example.test';
    process.env.PUBLIC_SITE_URL = 'https://secureplaybr.com';
    process.env.EMAIL_TOTAL_DAILY_LIMIT = '10';
    process.env.EMAIL_RESERVA_TRANSACIONAL = '4';
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));
  });
  afterEach(() => {
    fetchMock.mockRestore();
    process.env = { ...ambiente };
  });

  it('lê os limites do ambiente com padrões 95 e 30', () => {
    expect(limiteTotalDiario('')).toBe(95);
    expect(limiteTotalDiario('abc')).toBe(95);
    expect(limiteTotalDiario('0')).toBe(95);
    expect(limiteTotalDiario('50')).toBe(50);
    expect(reservaTransacional('')).toBe(30);
    expect(reservaTransacional('0')).toBe(0);
    expect(reservaTransacional('-1')).toBe(30);
    expect(tetoDaCategoria('transacional', 95, 30)).toBe(95);
    expect(tetoDaCategoria('resumo', 95, 30)).toBe(65);
    expect(tetoDaCategoria('resumo', 20, 30)).toBe(0);
  });

  it('resumos param no total menos a reserva; transacionais usam a reserva até o total', async () => {
    const redis = redisFalso();
    const email = new EmailService(redis as unknown as RedisService);
    const enviar = (categoria: 'resumo' | 'transacional', n: number) =>
      email.sendComposed(`d${n}@x.com`, conteudo, `k-${n}`, {}, categoria);

    for (let i = 0; i < 6; i++) await enviar('resumo', i);
    expect(await email.orcamentoDisponivel('resumo')).toBe(false);
    expect(await email.orcamentoDisponivel('transacional')).toBe(true);
    await expect(enviar('resumo', 99)).rejects.toBeInstanceOf(
      OrcamentoEmailEsgotado,
    );
    // A reserva (4) continua inteira para os transacionais.
    for (let i = 0; i < 4; i++) await enviar('transacional', 100 + i);
    await expect(enviar('transacional', 200)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect([...redis.valores.values()]).toEqual([10]);
  });

  it('transacionais primeiro tiram espaço dos resumos, nunca o contrário', async () => {
    const redis = redisFalso();
    const email = new EmailService(redis as unknown as RedisService);
    for (let i = 0; i < 5; i++)
      await email.sendVerification(`t${i}@x.com`, `tok-${i}`);
    // 5 usados; teto do resumo é 6: só mais um resumo cabe.
    await email.sendComposed('r1@x.com', conteudo, 'r1', {}, 'resumo');
    await expect(
      email.sendComposed('r2@x.com', conteudo, 'r2', {}, 'resumo'),
    ).rejects.toBeInstanceOf(OrcamentoEmailEsgotado);
    await email.sendPasswordReset('t9@x.com', 'tok-9', 30);
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('sem Redis: transacional segue e resumo não sai (fail-closed)', async () => {
    const quebrado = {
      get: jest.fn().mockRejectedValue(new Error('down')),
      eval: jest.fn().mockRejectedValue(new Error('down')),
    };
    const email = new EmailService(quebrado as unknown as RedisService);
    await email.sendVerification('a@x.com', 'tok');
    await expect(
      email.sendComposed('b@x.com', conteudo, 'k', {}, 'resumo'),
    ).rejects.toBeInstanceOf(OrcamentoEmailEsgotado);
    expect(await email.orcamentoDisponivel('resumo')).toBe(false);
    expect(await email.orcamentoDisponivel('transacional')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const semRedis = new EmailService();
    await expect(
      semRedis.sendComposed('b@x.com', conteudo, 'k', {}, 'resumo'),
    ).rejects.toBeInstanceOf(OrcamentoEmailEsgotado);
    await semRedis.sendComposed('c@x.com', conteudo, 'k2');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('conta por dia de Brasília e não registra endereço nos logs', async () => {
    const redis = redisFalso();
    const email = new EmailService(redis as unknown as RedisService);
    const avisos = jest
      .spyOn(
        (email as unknown as { logger: { warn: (m: string) => void } }).logger,
        'warn',
      )
      .mockImplementation(() => undefined);
    process.env.EMAIL_TOTAL_DAILY_LIMIT = '1';
    process.env.EMAIL_RESERVA_TRANSACIONAL = '0';
    await email.sendComposed('pessoa@x.com', conteudo, 'a', {}, 'resumo');
    await expect(
      email.sendComposed('pessoa@x.com', conteudo, 'b', {}, 'resumo'),
    ).rejects.toBeInstanceOf(OrcamentoEmailEsgotado);
    const [chave] = [...redis.valores.keys()];
    expect(chave).toMatch(/^email:orcamento:total:\d{4}-\d{2}-\d{2}$/);
    expect(avisos.mock.calls.flat().join(' ')).not.toContain('pessoa@x.com');
  });

  it('assunto sem quebra de linha e só cabeçalhos List-* sem CR/LF', async () => {
    const email = new EmailService(redisFalso() as unknown as RedisService);
    await email.sendComposed(
      'a@x.com',
      { ...conteudo, subject: 'Turma 7A\r\nBcc: x@y.com' },
      'k',
      {
        'List-Unsubscribe': '<https://secureplaybr.com/x>',
        'List-Help': 'a\r\nBcc: x@y.com',
        Bcc: 'x@y.com',
      },
    );
    const corpo = JSON.parse(
      (fetchMock.mock.calls[0] as [string, { body: string }])[1].body,
    ) as { subject: string; headers: Record<string, string> };
    expect(corpo.subject).toBe('Turma 7A Bcc: x@y.com');
    expect(corpo.headers).toEqual({
      'List-Unsubscribe': '<https://secureplaybr.com/x>',
    });
  });
});
