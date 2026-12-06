import { Role } from '../auth/roles.enum';
import { hashToken } from '../responsaveis/responsaveis-regras';
import {
  corteSemAtividade,
  limitesDoMes,
  mesAnterior,
  mesDoRelatorio,
  mesPorExtenso,
  novaPreferencia,
  proximoMes,
  semanaDoRelatorio,
  tipoDoPapel,
  tokenDescadastro,
} from './relatorios-email-regras';

describe('agenda dos relatórios por e-mail (fuso de Brasília)', () => {
  it('semanal: a partir de segunda 08:00 relata a semana anterior', () => {
    // Segunda 07/12/2026: 07:59 em Brasília = 10:59 UTC.
    expect(semanaDoRelatorio(new Date('2026-12-07T10:59:00Z'))).toBeNull();
    expect(semanaDoRelatorio(new Date('2026-12-07T11:00:00Z'))).toBe(
      '2026-11-30',
    );
    // Domingo 23:59 em Brasília ainda é catch-up da semana de 30/11.
    expect(semanaDoRelatorio(new Date('2026-12-14T02:59:00Z'))).toBe(
      '2026-11-30',
    );
    // Domingo à noite em UTC já é segunda em UTC, mas ainda domingo em Brasília.
    expect(semanaDoRelatorio(new Date('2026-12-14T02:00:00Z'))).toBe(
      '2026-11-30',
    );
    expect(semanaDoRelatorio(new Date('2026-12-14T03:00:00Z'))).toBeNull();
  });

  it('mensal: a partir do dia 1 às 08:00 relata o mês anterior', () => {
    expect(mesDoRelatorio(new Date('2026-12-01T10:59:00Z'))).toBeNull();
    expect(mesDoRelatorio(new Date('2026-12-01T11:00:00Z'))).toBe('2026-11');
    expect(mesDoRelatorio(new Date('2026-12-20T15:00:00Z'))).toBe('2026-11');
    // 31/12 às 23:30 em Brasília ainda é dezembro (UTC já é janeiro).
    expect(mesDoRelatorio(new Date('2027-01-01T02:30:00Z'))).toBe('2026-11');
    expect(mesDoRelatorio(new Date('2027-01-01T11:00:00Z'))).toBe('2026-12');
  });

  it('limites e nomes do mês', () => {
    expect(mesAnterior('2027-01')).toBe('2026-12');
    expect(proximoMes('2026-12')).toBe('2027-01');
    const { inicio, fim } = limitesDoMes('2026-11');
    expect(inicio.toISOString()).toBe('2026-11-01T03:00:00.000Z');
    expect(fim.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(mesPorExtenso('2026-03')).toBe('março de 2026');
    expect(
      corteSemAtividade(new Date('2026-12-15T12:00:00Z')).toISOString(),
    ).toBe('2026-12-01T12:00:00.000Z');
  });

  it('tipo pelo papel: só professor e direção da escola recebem', () => {
    expect(tipoDoPapel(Role.TEACHER)).toBe('semanal_professor');
    expect(tipoDoPapel(Role.ADMIN)).toBe('mensal_escola');
    expect(tipoDoPapel(Role.PLATFORM_ADMIN)).toBeNull();
    expect(tipoDoPapel(Role.USER)).toBeNull();
    expect(tipoDoPapel(undefined)).toBeNull();
  });

  it('token de descadastro: 43 caracteres, depende da chave do servidor e só o hash fica na linha', () => {
    process.env.JWT_SECRET = 'segredo-a';
    const linha = novaPreferencia(5, 'semanal_professor');
    const token = tokenDescadastro(linha.descadastro_chave);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(linha).toMatchObject({ usuario_id: 5, ativo: true });
    expect(linha.descadastro_token_hash).toBe(hashToken(token));
    expect(JSON.stringify(linha)).not.toContain(token);
    process.env.JWT_SECRET = 'segredo-b';
    expect(tokenDescadastro(linha.descadastro_chave)).not.toBe(token);
  });
});
