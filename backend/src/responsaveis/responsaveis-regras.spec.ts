import {
  FORMATO_TOKEN,
  expiraConfirmacao,
  expiraRelatorio,
  gerarToken,
  hashToken,
  limiteDiarioEmails,
  mascararEmail,
  normalizarEmail,
  novoResponsavel,
  primeiroNome,
  semanaDoResumo,
  tokenDescadastro,
} from './responsaveis-regras';

describe('responsáveis: e-mail', () => {
  it('normaliza caixa e espaços e recusa o que não é e-mail', () => {
    expect(normalizarEmail('  Mae.Ana@Exemplo.COM ')).toBe(
      'mae.ana@exemplo.com',
    );
    for (const ruim of [
      '',
      'ana',
      'ana@',
      'ana@x',
      'a b@x.com',
      '<script>@x.com',
      'ana@x..com',
      '.ana@x.com',
      'ana..b@x.com',
      `${'a'.repeat(65)}@x.com`,
      `a@${'b'.repeat(250)}.com`,
      42,
      null,
    ])
      expect(normalizarEmail(ruim)).toBeNull();
  });

  it('mascara mantendo só a primeira letra e o domínio', () => {
    expect(mascararEmail('maria@gmail.com')).toBe('m***@gmail.com');
    expect(mascararEmail('a@b.co')).toBe('a***@b.co');
    expect(mascararEmail('semarroba')).toBe('***');
  });
});

describe('responsáveis: tokens', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'segredo-de-teste';
  });

  it('token tem 32 bytes em base64url e o banco guarda só o SHA-256', () => {
    const token = gerarToken();
    expect(token).toMatch(FORMATO_TOKEN);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(gerarToken()).not.toBe(token);
    expect(hashToken(token)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken(token)).not.toContain(token);
  });

  it('descadastro: mesmo token para a mesma chave, outro com outra chave do servidor', () => {
    const chave = gerarToken();
    const token = tokenDescadastro(chave);
    expect(token).toMatch(FORMATO_TOKEN);
    expect(tokenDescadastro(chave)).toBe(token);
    expect(token).not.toBe(chave);
    process.env.JWT_SECRET = 'outro-segredo';
    expect(tokenDescadastro(chave)).not.toBe(token);
  });

  it('linha nova nasce pendente, na fila e com o hash do descadastro', () => {
    const linha = novoResponsavel({
      alunoId: 7,
      empresaId: 3,
      email: 'mae@x.com',
      criadoPor: 2,
    });
    expect(linha).toMatchObject({
      aluno_id: 7,
      empresa_id: 3,
      status: 'pendente',
      confirmacao_token_hash: null,
      confirmacao_enviada_em: null,
    });
    expect(linha.descadastro_token_hash).toBe(
      hashToken(tokenDescadastro(linha.descadastro_chave!)),
    );
  });

  it('validade: confirmação 7 dias, relatório 14 dias, prévia da gestão 1 hora', () => {
    const agora = new Date('2026-12-07T12:00:00Z');
    expect(expiraConfirmacao(agora).toISOString()).toBe(
      '2026-12-14T12:00:00.000Z',
    );
    expect(expiraRelatorio('resumo', agora).toISOString()).toBe(
      '2026-12-21T12:00:00.000Z',
    );
    expect(expiraRelatorio('gestao', agora).toISOString()).toBe(
      '2026-12-07T13:00:00.000Z',
    );
  });
});

describe('responsáveis: aluno e limite', () => {
  it('usa só o primeiro nome; sem nome, o apelido', () => {
    expect(primeiroNome({ name: '  Ana Clara Souza ' })).toBe('Ana');
    expect(primeiroNome({ name: '', nickname: 'Aninha' })).toBe('Aninha');
    expect(primeiroNome({})).toBe('Aluno');
  });

  it('limite diário: padrão 80, configurável por EMAIL_RESPONSAVEIS_DAILY_LIMIT', () => {
    expect(limiteDiarioEmails(undefined)).toBe(80);
    expect(limiteDiarioEmails('abc')).toBe(80);
    expect(limiteDiarioEmails('0')).toBe(80);
    expect(limiteDiarioEmails(' 25 ')).toBe(25);
  });
});

describe('responsáveis: semana do resumo (Brasília)', () => {
  it('sai a partir de segunda 09:00 e resume a semana anterior', () => {
    // Segunda 07/12/2026 08:59 em Brasília = 11:59 UTC.
    expect(semanaDoResumo(new Date('2026-12-07T11:59:00Z'))).toBeNull();
    expect(semanaDoResumo(new Date('2026-12-07T12:00:00Z'))).toBe('2026-11-30');
    // Terça e domingo seguintes ainda são a mesma semana (quem ficou para trás).
    expect(semanaDoResumo(new Date('2026-12-08T15:00:00Z'))).toBe('2026-11-30');
    expect(semanaDoResumo(new Date('2026-12-14T02:00:00Z'))).toBe('2026-11-30');
    // Domingo 23:30 em Brasília (segunda 02:30 UTC) ainda não é a semana nova.
    expect(semanaDoResumo(new Date('2026-12-14T11:00:00Z'))).toBeNull();
  });
});
