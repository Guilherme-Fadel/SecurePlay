import { BadRequestException, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { contaDeTeste } from '../mfa/mfa-test-support';
import { Role } from '../roles.enum';
import { LoginExternoService } from './login-externo.service';
import { CLIENT_ID, LojaEmMemoria, googleSimulado } from './oidc-test-support';

const SENHA = 'senha-forte-de-teste';

async function cenario() {
  const ambiente = { ...process.env };
  Object.assign(process.env, {
    GOOGLE_OAUTH_CLIENT_ID: CLIENT_ID,
    GOOGLE_OAUTH_CLIENT_SECRET: 'segredo',
    PUBLIC_SITE_URL: 'https://secureplaybr.com',
  });
  const senha = await bcrypt.hash(SENHA, 4);
  const loja = new LojaEmMemoria();
  loja.dominios.set(1, ['escola.edu.br']);
  loja.dominios.set(2, ['outra.edu.br']);
  const contas = [
    contaDeTeste({ id: 1, role: Role.ADMIN, empresa_id: 1, password: senha }),
    contaDeTeste({
      id: 10,
      email: 'prof@escola.edu.br',
      role: Role.TEACHER,
      empresa_id: 1,
      password: senha,
    }),
    contaDeTeste({ id: 30, role: Role.TEACHER, empresa_id: 2 }),
    contaDeTeste({ id: 40, role: Role.COORDINATOR, empresa_id: 1 }),
  ];
  for (const conta of contas) loja.contas.set(conta.id, conta);
  for (const id of [10, 30])
    await loja.criarVinculo({
      usuarioId: id,
      provedor: 'google',
      sub: `sub-${id}`,
      email: `${id}@escola.edu.br`,
    });
  const auditoria: { acao: string; atorId: number; alvoId?: number }[] = [];
  const servico = new LoginExternoService(
    loja as never,
    new JwtService(),
    {} as never,
    {} as never,
    {
      registrar: (e: { acao: string; atorId: number; alvoId?: number }) => {
        auditoria.push(e);
        return Promise.resolve();
      },
    } as never,
    googleSimulado([]).buscar,
  );
  return {
    loja,
    servico,
    auditoria,
    restaurar: () => {
      process.env = ambiente;
    },
  };
}

describe('LoginExternoService: vínculo na conta e na administração', () => {
  let c: Awaited<ReturnType<typeof cenario>>;
  beforeEach(async () => {
    c = await cenario();
  });
  afterEach(() => c.restaurar());

  it('"Minha conta" mostra o vínculo sem o sub', async () => {
    const status = await c.servico.statusProprio(10);
    expect(status).toEqual(
      expect.objectContaining({
        disponivel: true,
        vinculado: true,
        email: '10@escola.edu.br',
      }),
    );
    expect(JSON.stringify(status)).not.toContain('sub-10');
  });

  it('desvincular a própria conta exige a senha atual', async () => {
    await expect(c.servico.desvincularProprio(10, 'errada')).rejects.toThrow(
      BadRequestException,
    );
    await expect(c.servico.desvincularProprio(10, '')).rejects.toThrow(
      BadRequestException,
    );
    expect(c.loja.vinculos).toHaveLength(2);

    const status = await c.servico.desvincularProprio(10, SENHA);
    expect(status.vinculado).toBe(false);
    expect(c.loja.vinculos.map((v) => v.usuario_id)).toEqual([30]);
    expect(c.auditoria).toEqual([
      expect.objectContaining({
        acao: 'login_google.desvinculado',
        atorId: 10,
        alvoId: 10,
      }),
    ]);
  });

  it('administração da escola remove o vínculo de alguém da escola', async () => {
    const antes = c.loja.contas.get(10)!.session_version ?? 0;
    const status = await c.servico.removerVinculoDePessoaDaEscola(1, 10);
    expect(status.vinculado).toBe(false);
    // Sessões abertas pelo Google caem junto.
    expect(c.loja.contas.get(10)!.session_version).toBe(antes + 1);
    expect(c.auditoria).toEqual([
      expect.objectContaining({
        acao: 'login_google.desvinculado',
        atorId: 1,
        alvoId: 10,
      }),
    ]);
  });

  it('administração não mexe em pessoa de outra escola', async () => {
    await expect(
      c.servico.removerVinculoDePessoaDaEscola(1, 30),
    ).rejects.toThrow(NotFoundException);
    await expect(c.servico.statusDePessoaDaEscola(1, 30)).rejects.toThrow(
      NotFoundException,
    );
    expect(c.loja.vinculos).toHaveLength(2);
    expect(c.loja.contas.get(30)!.session_version ?? 0).toBe(0);
  });

  it('só a direção (admin) gere domínios e vínculos, pela escola do banco', async () => {
    await expect(c.servico.dominiosDaEscola(40)).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      c.servico.removerVinculoDePessoaDaEscola(40, 10),
    ).rejects.toThrow(NotFoundException);
  });

  it('salva domínios normalizados, audita a mudança e vazio desliga', async () => {
    const r = await c.servico.salvarDominiosDaEscola(1, [
      'Escola.edu.br',
      'rede.edu.br',
    ]);
    expect(r).toEqual({
      dominios: ['escola.edu.br', 'rede.edu.br'],
      googleConfigurado: true,
    });
    expect(c.auditoria.map((e) => e.acao)).toEqual([
      'login_google.dominios_alterados',
    ]);
    await c.servico.salvarDominiosDaEscola(1, []);
    expect(c.loja.dominios.get(1)).toEqual([]);
    expect((await c.servico.statusProprio(10)).disponivel).toBe(false);
    await expect(
      c.servico.salvarDominiosDaEscola(1, ['gmail.com']),
    ).rejects.toThrow(BadRequestException);
  });
});
