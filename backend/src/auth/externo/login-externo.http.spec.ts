import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtModule, JwtService } from '@nestjs/jwt';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import cookie from '@fastify/cookie';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { RedisService } from '../../redis/redis.service';
import { RegistrationService } from '../../registration/registration.service';
import { UsuarioService } from '../../usuario/usuario.service';
import { AuthService } from '../auth.service';
import { LoginAttemptsService } from '../login-attempts.service';
import { MFA_CHALLENGE_COOKIE } from '../mfa/mfa-challenge';
import { MfaService } from '../mfa/mfa.service';
import { MfaStore } from '../mfa/mfa.store';
import {
  FakeAttempts,
  FakeMfaStore,
  contaDeTeste,
} from '../mfa/mfa-test-support';
import { Role } from '../roles.enum';
import { LoginExternoController } from './login-externo.controller';
import {
  BUSCA_HTTP,
  LoginExternoService,
  RECUSA_LOGIN_EXTERNO,
} from './login-externo.service';
import { LOGIN_EXTERNO_COOKIE } from './oauth-state';
import {
  CLIENT_ID,
  LojaEmMemoria,
  assinarIdToken,
  claimsValidas,
  googleSimulado,
  parDeChaves,
} from './oidc-test-support';
import { VinculosStore } from './vinculos.store';

const JWT_SECRET = 'segredo-jwt-de-teste-com-mais-de-32-caracteres';
const SITE = 'https://secureplaybr.com';

class RedisDoTeste {
  readonly chaves = new Set<string>();
  acquireLease(chave: string) {
    if (this.chaves.has(chave)) return Promise.resolve(false);
    this.chaves.add(chave);
    return Promise.resolve(true);
  }
}

type Cookie = { name: string; value: string; httpOnly?: boolean };
type Resposta = {
  statusCode: number;
  body: string;
  cookies: Cookie[];
  headers: Record<string, unknown>;
  json<T = Record<string, unknown>>(): T;
};

const chave = parDeChaves('chave-google');

async function cenario(env: Record<string, string | undefined> = {}) {
  const ambiente = { ...process.env };
  Object.assign(process.env, {
    JWT_SECRET,
    GOOGLE_OAUTH_CLIENT_ID: CLIENT_ID,
    GOOGLE_OAUTH_CLIENT_SECRET: 'segredo-do-cliente',
    GOOGLE_OAUTH_REDIRECT_URI: '',
    PUBLIC_SITE_URL: SITE,
    MFA_ENCRYPTION_KEY: '',
    COOKIE_SAME_SITE: 'lax',
    ...env,
  });

  const loja = new LojaEmMemoria();
  loja.dominios.set(1, ['escola.edu.br']);
  loja.contas.set(
    10,
    contaDeTeste({
      id: 10,
      email: 'prof@escola.edu.br',
      role: Role.TEACHER,
      empresa_id: 1,
      session_version: 3,
    }),
  );
  loja.contas.set(
    20,
    contaDeTeste({
      id: 20,
      email: 'aluno@escola.edu.br',
      role: Role.USER,
      empresa_id: 1,
    }),
  );
  const google = googleSimulado([chave]);
  const redis = new RedisDoTeste();
  const auditoria: { acao: string; alvoId?: number | null }[] = [];
  const eventos = { emit: jest.fn() };

  const module = await Test.createTestingModule({
    imports: [
      JwtModule.register({
        global: true,
        secret: JWT_SECRET,
        signOptions: { expiresIn: '2h' },
      }),
    ],
    controllers: [LoginExternoController],
    providers: [
      LoginExternoService,
      AuthService,
      MfaService,
      { provide: VinculosStore, useValue: loja },
      { provide: BUSCA_HTTP, useValue: google.buscar },
      { provide: RedisService, useValue: redis },
      { provide: MfaStore, useValue: new FakeMfaStore(loja.contas) },
      { provide: LoginAttemptsService, useValue: new FakeAttempts() },
      {
        provide: UsuarioService,
        useValue: {
          getUsuarioDados: (id: number) =>
            Promise.resolve({ userId: id, role: loja.contas.get(id)?.role }),
        },
      },
      { provide: RegistrationService, useValue: {} },
      { provide: EventEmitter2, useValue: eventos },
      {
        provide: AdminAuditService,
        useValue: {
          registrar: (e: { acao: string; alvoId?: number | null }) => {
            auditoria.push(e);
            return Promise.resolve();
          },
        },
      },
      {
        provide: ConfigService,
        useValue: { get: (key: string) => process.env[key] },
      },
    ],
  }).compile();
  const app = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger: false },
  );
  await app.register(cookie as never);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const cookieDe = (res: Resposta, nome: string) =>
    res.cookies.find((item) => item.name === nome);

  /** Começa a tentativa; devolve o cookie, o state e o nonce que foram ao Google. */
  const iniciar = async () => {
    const res = (await app.inject({
      method: 'POST',
      url: '/auth/google/inicio',
    })) as unknown as Resposta;
    expect(res.statusCode).toBe(200);
    const url = new URL(res.json<{ url: string }>().url);
    const tentativa = cookieDe(res, LOGIN_EXTERNO_COOKIE);
    if (!tentativa) throw new Error('sem cookie da tentativa');
    return {
      res,
      url,
      cookie: tentativa,
      state: url.searchParams.get('state')!,
      nonce: url.searchParams.get('nonce')!,
    };
  };

  /** Google devolve um ID token com estas claims na troca do código. */
  const googleDevolve = (claims: Record<string, unknown>) => {
    google.estado.idToken = assinarIdToken(chave, claimsValidas(claims));
  };

  const voltar = (
    t: { cookie: Cookie; state: string },
    payload: Record<string, unknown> = {},
  ) =>
    app.inject({
      method: 'POST',
      url: '/auth/google/callback',
      payload: { code: 'codigo-do-google', state: t.state, ...payload },
      headers: { cookie: `${LOGIN_EXTERNO_COOKIE}=${t.cookie.value}` },
    }) as unknown as Promise<Resposta>;

  return {
    app,
    loja,
    google,
    redis,
    auditoria,
    eventos,
    jwt: app.get(JwtService),
    cookieDe,
    iniciar,
    googleDevolve,
    voltar,
    encerrar: async () => {
      await app.close();
      process.env = ambiente;
    },
  };
}

type Cenario = Awaited<ReturnType<typeof cenario>>;

describe('Login com Google (HTTP, Google simulado)', () => {
  let c: Cenario;
  afterEach(async () => {
    await c?.encerrar();
  });

  describe('capacidades públicas', () => {
    it('desligado sem ID e segredo do cliente', async () => {
      c = await cenario({
        GOOGLE_OAUTH_CLIENT_ID: '',
        GOOGLE_OAUTH_CLIENT_SECRET: '',
      });
      const res = await c.app.inject({ url: '/auth/capacidades' });
      expect(res.json()).toEqual({ loginGoogle: false });
      const inicio = await c.app.inject({
        method: 'POST',
        url: '/auth/google/inicio',
      });
      expect(inicio.statusCode).toBe(404);
    });

    it('ligado com o cliente configurado e alguma escola com domínio, sem revelar qual', async () => {
      c = await cenario();
      const res = await c.app.inject({ url: '/auth/capacidades' });
      expect(res.json()).toEqual({ loginGoogle: true });
      expect(res.body).not.toContain('escola.edu.br');
    });

    it('desligado quando nenhuma escola cadastrou domínio', async () => {
      c = await cenario();
      c.loja.dominios.clear();
      const res = await c.app.inject({ url: '/auth/capacidades' });
      expect(res.json()).toEqual({ loginGoogle: false });
    });
  });

  it('início grava a tentativa em cookie httpOnly curto e manda ao Google com PKCE', async () => {
    c = await cenario();
    const t = await c.iniciar();
    expect(t.url.origin).toBe('https://accounts.google.com');
    expect(t.url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(t.url.searchParams.get('redirect_uri')).toBe(`${SITE}/login/google`);
    expect(t.cookie).toEqual(
      expect.objectContaining({ httpOnly: true, sameSite: 'Lax', maxAge: 600 }),
    );
    expect(t.res.headers['cache-control']).toBe('private, no-store');
  });

  it('primeiro login: vincula pelo e-mail e domínio, abre a sessão no mesmo cookie do login normal', async () => {
    c = await cenario();
    const t = await c.iniciar();
    c.googleDevolve({ nonce: t.nonce });
    const res = await c.voltar(t);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(
      expect.objectContaining({ user: { userId: 10, role: Role.TEACHER } }),
    );
    const sessao = c.cookieDe(res, 'token');
    expect(sessao?.httpOnly).toBe(true);
    const payload = c.jwt.verify<{ sub: number; sessionVersion: number }>(
      sessao!.value,
    );
    expect(payload).toEqual(
      expect.objectContaining({ sub: 10, sessionVersion: 3 }),
    );
    // A tentativa é apagada na volta.
    expect(c.cookieDe(res, LOGIN_EXTERNO_COOKIE)?.value).toBe('');
    expect(c.loja.vinculos).toEqual([
      expect.objectContaining({ usuario_id: 10, sub: '109876543210' }),
    ]);
    expect(c.auditoria.map((e) => e.acao)).toEqual(['login_google.vinculado']);
    // Mesmo evento de sessão emitida do login por senha (último acesso).
    expect(c.eventos.emit).toHaveBeenCalledWith(expect.any(String), {
      userId: 10,
    });
    // Nada do Google é guardado nem devolvido.
    expect(res.body).not.toContain('descartado');
  });

  it('MFA: conta de equipe recebe o desafio do MFA, nunca a sessão direta', async () => {
    c = await cenario({
      MFA_ENCRYPTION_KEY: 'chave-mfa-de-teste-com-mais-de-32-caracteres',
    });
    const t = await c.iniciar();
    c.googleDevolve({ nonce: t.nonce });
    const res = await c.voltar(t);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(
      expect.objectContaining({ requiresMfa: true, mfaSetupRequired: true }),
    );
    expect(c.cookieDe(res, MFA_CHALLENGE_COOKIE)).toBeDefined();
    expect(c.cookieDe(res, 'token')).toBeUndefined();
  });

  it('MFA redefinido pela gestão: Google não abre sessão', async () => {
    c = await cenario();
    c.loja.contas.get(10)!.mfa_reset_required = true;
    const t = await c.iniciar();
    c.googleDevolve({ nonce: t.nonce });
    const res = await c.voltar(t);
    expect(res.json()).toEqual(
      expect.objectContaining({ requiresMfaRecovery: true }),
    );
    expect(c.cookieDe(res, 'token')).toBeUndefined();
  });

  describe('recusas com a mesma mensagem genérica', () => {
    const recusado = (res: Resposta) => {
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual(
        expect.objectContaining({ ...RECUSA_LOGIN_EXTERNO }),
      );
      expect(res.cookies.find((x) => x.name === 'token')).toBeUndefined();
    };

    it('aluno', async () => {
      c = await cenario();
      const t = await c.iniciar();
      c.googleDevolve({
        nonce: t.nonce,
        sub: 'sub-aluno',
        email: 'aluno@escola.edu.br',
      });
      recusado(await c.voltar(t));
      expect(c.loja.vinculos).toEqual([]);
    });

    it('conta inexistente', async () => {
      c = await cenario();
      const t = await c.iniciar();
      c.googleDevolve({ nonce: t.nonce, email: 'ninguem@escola.edu.br' });
      recusado(await c.voltar(t));
    });

    it('e-mail não verificado no Google', async () => {
      c = await cenario();
      const t = await c.iniciar();
      c.googleDevolve({ nonce: t.nonce, email_verified: false });
      recusado(await c.voltar(t));
      expect(c.loja.vinculos).toEqual([]);
    });

    it('nonce de outra tentativa', async () => {
      c = await cenario();
      const t = await c.iniciar();
      c.googleDevolve({ nonce: 'nonce-antigo' });
      recusado(await c.voltar(t));
    });

    it('state diferente do cookie (CSRF de login)', async () => {
      c = await cenario();
      const t = await c.iniciar();
      c.googleDevolve({ nonce: t.nonce });
      recusado(await c.voltar(t, { state: 'state-do-atacante' }));
      expect(c.google.estado.trocas).toHaveLength(0);
    });

    it('sem o cookie da tentativa (outro navegador)', async () => {
      c = await cenario();
      const t = await c.iniciar();
      c.googleDevolve({ nonce: t.nonce });
      const res = (await c.app.inject({
        method: 'POST',
        url: '/auth/google/callback',
        payload: { code: 'c', state: t.state },
      })) as unknown as Resposta;
      recusado(res);
    });

    it('a mesma volta só vale uma vez (state reutilizado)', async () => {
      c = await cenario();
      const t = await c.iniciar();
      c.googleDevolve({ nonce: t.nonce });
      expect((await c.voltar(t)).statusCode).toBe(200);
      recusado(await c.voltar(t));
      // A segunda entrada (pelo sub) não grava novo vínculo nem evento de vínculo.
      expect(c.auditoria.map((e) => e.acao)).toEqual([
        'login_google.vinculado',
      ]);
      expect(c.google.estado.trocas).toHaveLength(1);
    });
  });

  describe('volta direta na API (GET), sem open redirect', () => {
    const DIRETO = {
      GOOGLE_OAUTH_REDIRECT_URI:
        'https://secureplay-api.onrender.com/auth/google/callback',
    };

    const direto = (c: Cenario, query: string, cookieValor?: string) =>
      c.app.inject({
        method: 'GET',
        url: `/auth/google/callback?${query}`,
        headers: {
          host: 'atacante.example',
          'x-forwarded-host': 'atacante.example',
          referer: 'https://atacante.example/',
          ...(cookieValor
            ? { cookie: `${LOGIN_EXTERNO_COOKIE}=${cookieValor}` }
            : {}),
        },
      }) as unknown as Promise<Resposta>;

    it('sucesso: sessão no cookie e volta fixa ao site, sem token na URL', async () => {
      c = await cenario(DIRETO);
      const t = await c.iniciar();
      expect(t.url.searchParams.get('redirect_uri')).toBe(
        DIRETO.GOOGLE_OAUTH_REDIRECT_URI,
      );
      c.googleDevolve({ nonce: t.nonce });
      const res = await direto(
        c,
        `code=x&state=${encodeURIComponent(t.state)}&redirect=https://atacante.example&next=//atacante.example`,
        t.cookie.value,
      );
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe(`${SITE}/login/google?resultado=ok`);
      const sessao = c.cookieDe(res, 'token');
      expect(sessao).toBeDefined();
      expect(String(res.headers.location)).not.toContain(sessao!.value);
    });

    it('cancelado no Google', async () => {
      c = await cenario(DIRETO);
      const res = await direto(c, 'error=access_denied&state=x');
      expect(res.headers.location).toBe(
        `${SITE}/login/google?resultado=cancelado`,
      );
    });

    it('recusa vai ao mesmo destino fixo', async () => {
      c = await cenario(DIRETO);
      const res = await direto(c, 'code=x&state=y');
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe(
        `${SITE}/login/google?resultado=recusado`,
      );
    });

    it('MFA no modo direto: desafio no cookie e volta para a etapa do MFA', async () => {
      c = await cenario({
        ...DIRETO,
        MFA_ENCRYPTION_KEY: 'chave-mfa-de-teste-com-mais-de-32-caracteres',
      });
      const t = await c.iniciar();
      c.googleDevolve({ nonce: t.nonce });
      const res = await direto(
        c,
        `code=x&state=${encodeURIComponent(t.state)}`,
        t.cookie.value,
      );
      expect(res.headers.location).toBe(
        `${SITE}/login/google?resultado=mfa_cadastro`,
      );
      expect(c.cookieDe(res, MFA_CHALLENGE_COOKIE)).toBeDefined();
      expect(c.cookieDe(res, 'token')).toBeUndefined();
    });

    it('Google fora do ar vira "indisponível", sem detalhes', async () => {
      c = await cenario(DIRETO);
      const t = await c.iniciar();
      c.google.buscar.mockRejectedValueOnce(new Error('rede'));
      const res = await direto(
        c,
        `code=x&state=${encodeURIComponent(t.state)}`,
        t.cookie.value,
      );
      expect(res.headers.location).toBe(
        `${SITE}/login/google?resultado=indisponivel`,
      );
    });
  });
});
