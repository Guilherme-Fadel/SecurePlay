import { renderEmailHtml } from '../registration/email-layout';
import { EmailService } from '../registration/email.service';
import { emailConfirmacao, emailResumo } from './responsaveis-emails';
import type { ResumoDoPeriodo } from './responsaveis-dados';

const MARCA = {
  home: 'https://secureplaybr.com/',
  logo: 'https://secureplaybr.com/l.png',
  logoDark: 'https://secureplaybr.com/d.png',
  symbol: 'https://secureplaybr.com/s.png',
};

const RESUMO: ResumoDoPeriodo = {
  aulas_concluidas: 3,
  jogos_jogados: 5,
  xp_ganho: 120,
  tarefas_feitas: 2,
  tarefas_atrasadas: 1,
  medalha_desafio: 'Caça <Phishing>',
  certificados_novos: ['Senhas & "Privacidade"'],
};

describe('e-mails para responsáveis', () => {
  it('confirmação explica a finalidade, tem link de uso único e de descadastro', () => {
    const email = emailConfirmacao({
      primeiroNome: 'Ana',
      escola: 'Escola Horizonte',
      linkConfirmar: 'https://secureplaybr.com/responsavel/confirmar#tok',
      linkDescadastro: 'https://secureplaybr.com/responsavel/descadastrar#des',
    });
    expect(email.subject).toBe('Confirme os resumos de Ana na SecurePlay');
    expect(email.text).toContain('educação em segurança digital');
    expect(email.text).toContain('toda segunda-feira');
    expect(email.text).toContain('só pode ser usado uma vez');
    expect(email.content.unsubscribe?.url).toContain(
      '/responsavel/descadastrar#',
    );
    const html = renderEmailHtml(email.subject, email.content, MARCA);
    expect(html).toContain('a plataforma de educação');
    expect(html).toContain('Não quero receber.');
  });

  it('resumo escapa todo dado dinâmico no HTML e nunca usa o nome completo', () => {
    const email = emailResumo({
      primeiroNome: '<b>Ana</b>',
      escola: 'Escola "Horizonte" & Cia',
      turma: '5º <A>',
      semana: '2026-11-30',
      resumo: RESUMO,
      linkRelatorio: 'https://secureplaybr.com/responsavel/relatorio/x"y',
      linkDescadastro: 'https://secureplaybr.com/responsavel/descadastrar#d',
    });
    const html = renderEmailHtml(email.subject, email.content, MARCA);
    expect(html).not.toMatch(/<b>Ana<\/b>|<Phishing>|5º <A>|x"y/);
    expect(html).toContain('&lt;b&gt;Ana&lt;/b&gt;');
    expect(html).toContain('Caça &lt;Phishing&gt;');
    expect(html).toContain('Senhas &amp; &quot;Privacidade&quot;');
    expect(html).toContain('Tarefas atrasadas');
    expect(html).toContain('Cancelar os resumos.');
    expect(email.subject).toBe(
      'Semana de <b>Ana</b> na SecurePlay (30/11 a 06/12)',
    );
    expect(email.text).toContain('Aulas concluídas: 3');
  });

  it('sem turma, não mostra tarefas; sem atividade, convida a voltar', () => {
    const email = emailResumo({
      primeiroNome: 'Bia',
      escola: null,
      turma: null,
      semana: '2026-11-30',
      resumo: {
        ...RESUMO,
        aulas_concluidas: 0,
        jogos_jogados: 0,
        tarefas_feitas: 0,
        tarefas_atrasadas: 0,
        medalha_desafio: null,
        certificados_novos: [],
      },
      linkRelatorio: 'https://x/r',
      linkDescadastro: 'https://x/d',
    });
    expect(email.content.details?.items.map((i) => i.label)).not.toContain(
      'Tarefas feitas',
    );
    expect(email.text).toContain('não houve atividade');
  });
});

describe('EmailService.sendComposed', () => {
  const ambiente = { ...process.env };
  afterEach(() => {
    process.env = { ...ambiente };
    jest.restoreAllMocks();
  });

  it('manda HTML do layout e só cabeçalhos List-*', async () => {
    process.env.RESEND_API_KEY = 're_teste';
    process.env.EMAIL_FROM = 'SecurePlay <oi@secureplaybr.com>';
    process.env.PUBLIC_SITE_URL = 'https://secureplaybr.com';
    const fetch = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));
    const servico = new EmailService();
    expect(servico.siteUrl('/responsavel/confirmar', 'abc')).toBe(
      'https://secureplaybr.com/responsavel/confirmar#abc',
    );
    await servico.sendComposed(
      'mae@x.com',
      emailConfirmacao({
        primeiroNome: 'Ana',
        escola: null,
        linkConfirmar: 'https://secureplaybr.com/responsavel/confirmar#t',
        linkDescadastro: 'https://secureplaybr.com/responsavel/descadastrar#d',
      }),
      'chave-1',
      { 'List-Unsubscribe': '<https://x/d>', 'X-Outro': 'nao' },
    );
    const [, init] = fetch.mock.calls[0] as [string, RequestInit];
    const corpo = JSON.parse(init.body as string) as {
      to: string[];
      headers: Record<string, string>;
      html: string;
    };
    expect(corpo.to).toEqual(['mae@x.com']);
    expect(corpo.headers).toEqual({ 'List-Unsubscribe': '<https://x/d>' });
    expect(corpo.html).toContain('Comunicação com a família');
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe(
      'chave-1',
    );
  });
});
