import { EmailService } from './email.service';
import {
  CHAVE_FALHAS_EMAIL,
  chaveDosEnvios,
  lerEstatisticasEmail,
  registrarEnvioEmail,
  tipoDoComposto,
} from './email-estatisticas';
import { SCRIPT_CONSUMIR_ORCAMENTO } from './email-orcamento';
import type { RedisService } from '../redis/redis.service';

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

/** Chamadas ao script de estatística (o de orçamento sempre libera). */
function redisFalso() {
  const estatisticas: Array<{ chaves: string[]; args: (string | number)[] }> =
    [];
  const redis = {
    estatisticas,
    eval: jest.fn(
      (script: string, chaves: string[], args: (string | number)[]) => {
        if (script !== SCRIPT_CONSUMIR_ORCAMENTO)
          estatisticas.push({ chaves, args });
        return Promise.resolve(1);
      },
    ),
  };
  return redis;
}

describe('Estatísticas de e-mail do painel de saúde', () => {
  const ambiente = { ...process.env };
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env.RESEND_API_KEY = 'fixture-not-a-real-key';
    process.env.EMAIL_FROM = 'fixture@example.test';
    process.env.PUBLIC_SITE_URL = 'https://secureplaybr.com';
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));
  });
  afterEach(() => {
    fetchMock.mockRestore();
    process.env = { ...ambiente };
  });

  it('tipo do e-mail composto sai do prefixo da chave de idempotência', () => {
    expect(tipoDoComposto('responsavel-confirmacao-abc')).toBe(
      'responsavel_confirmacao',
    );
    expect(tipoDoComposto('responsavel-resumo-1-2026-11-30')).toBe(
      'responsavel_resumo',
    );
    expect(tipoDoComposto('relatorio-semanal_professor-5-2026-11-30')).toBe(
      'relatorio_professor',
    );
    expect(tipoDoComposto('relatorio-mensal_escola-5-2026-11')).toBe(
      'relatorio_escola',
    );
    expect(tipoDoComposto('qualquer')).toBe('outro');
  });

  it('envio conta tipo e categoria; falha entra na lista só com tipo e horário', async () => {
    const redis = redisFalso();
    const email = new EmailService(redis as unknown as RedisService);
    await email.sendVerification('pessoa@exemplo.com', 'tok-secreto');
    fetchMock.mockResolvedValueOnce(
      new Response('{"message":"invalid pessoa@exemplo.com"}', { status: 422 }),
    );
    await expect(
      email.sendComposed(
        'responsavel@exemplo.com',
        conteudo,
        'responsavel-resumo-9-2026-11-30',
        {},
        'resumo',
      ),
    ).rejects.toThrow();

    expect(redis.estatisticas).toHaveLength(2);
    const [ok, falha] = redis.estatisticas;
    expect(ok.chaves[0]).toMatch(/^email:envios:\d{4}-\d{2}-\d{2}$/);
    expect(ok.chaves[1]).toBe(CHAVE_FALHAS_EMAIL);
    expect(ok.args.slice(0, 2)).toEqual([
      'verificacao:enviado',
      'categoria:transacional',
    ]);
    expect(ok.args[3]).toBe('');
    expect(falha.args.slice(0, 2)).toEqual([
      'responsavel_resumo:falha',
      'categoria:resumo',
    ]);
    expect(JSON.parse(String(falha.args[3]))).toEqual({
      tipo: 'responsavel_resumo',
      em: expect.any(String) as unknown,
    });
    const tudo = JSON.stringify(redis.estatisticas);
    for (const proibido of ['exemplo', 'tok-secreto', 'Assunto', 'invalid'])
      expect(tudo).not.toContain(proibido);
  });

  it('Redis fora do ar não atrapalha o envio', async () => {
    const redis = {
      eval: jest.fn((script: string) =>
        script === SCRIPT_CONSUMIR_ORCAMENTO
          ? Promise.resolve(1)
          : Promise.reject(new Error('down')),
      ),
    };
    const email = new EmailService(redis as unknown as RedisService);
    await expect(
      email.sendVerification('a@example.test', 'tok'),
    ).resolves.toBeUndefined();
    expect(() =>
      registrarEnvioEmail(
        {
          eval: () => {
            throw new Error('sem cliente');
          },
        } as unknown as RedisService,
        { tipo: 'outro', categoria: 'resumo', resultado: 'enviado' },
      ),
    ).not.toThrow();
  });

  it('leitura agrupa por tipo e categoria e ignora falhas inválidas', async () => {
    const agora = new Date('2026-12-07T15:00:00Z');
    const eval_ = jest.fn().mockResolvedValue([
      [
        'verificacao:enviado',
        '3',
        'verificacao:falha',
        '1',
        'responsavel_resumo:sem_cota',
        '4',
        'categoria:transacional',
        '4',
      ],
      [
        JSON.stringify({ tipo: 'verificacao', em: '2026-12-07T14:00:00Z' }),
        JSON.stringify({ tipo: 'invalido', em: 'x' }),
        'quebrado',
      ],
    ]);
    const lido = await lerEstatisticasEmail(
      { eval: eval_ } as unknown as RedisService,
      agora,
    );
    expect((eval_.mock.calls[0] as unknown[])[1]).toEqual([
      chaveDosEnvios('2026-12-07'),
      CHAVE_FALHAS_EMAIL,
    ]);
    expect(lido.porTipo).toEqual([
      { tipo: 'verificacao', enviados: 3, falhas: 1, semCota: 0 },
      { tipo: 'responsavel_resumo', enviados: 0, falhas: 0, semCota: 4 },
    ]);
    expect(lido.porCategoria).toEqual({ transacional: 4, resumo: 0 });
    expect(lido.falhasRecentes).toEqual([
      { tipo: 'verificacao', em: '2026-12-07T14:00:00Z' },
    ]);
  });
});
