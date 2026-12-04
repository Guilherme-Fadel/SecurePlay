import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtModule } from '@nestjs/jwt';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import cookie from '@fastify/cookie';
import * as bcrypt from 'bcrypt';
import { NOTIFICATION_EVENTS } from '../../notification/notification-events';
import { RedisService } from '../../redis/redis.service';
import { EmailService } from '../../registration/email.service';
import { RegistrationService } from '../../registration/registration.service';
import { Usuario } from '../../usuario/usuario.entity';
import { UsuarioService } from '../../usuario/usuario.service';
import { AuthController } from '../auth.controller';
import { AuthService } from '../auth.service';
import { LoginAttemptsService, loginSubject } from '../login-attempts.service';
import { IS_PUBLIC_KEY } from '../public.decorator';
import { Role } from '../roles.enum';
import { RolesGuard } from '../roles.guard';
import { MFA_CHALLENGE_COOKIE } from './mfa-challenge';
import { encryptMfaSecret } from './mfa-crypto';
import {
  MfaRecoveryAdminController,
  MfaRecoveryController,
} from './mfa-recovery.controller';
import { MFA_RECOVERY_MINUTES, MfaRecoveryService } from './mfa-recovery.service';
import { MfaController } from './mfa.controller';
import { MfaService } from './mfa.service';
import { MfaStore } from './mfa.store';
import {
  FakeAttempts,
  FakeMfaStore,
  FakeRedis,
  contaDeTeste,
} from './mfa-test-support';
import { base32Decode, generateTotpSecret, totpCode } from './totp';

const SENHA = 'senha-forte-de-teste';
const JWT_SECRET = 'segredo-jwt-de-teste-com-mais-de-32-caracteres';
const MFA_KEY = 'chave-mfa-de-teste-com-mais-de-32-caracteres';
const EMPRESA = 10;
const URL_RESET = (alvo: number, empresa = EMPRESA) =>
  `/platform/admin/empresas/${empresa}/usuarios/${alvo}/mfa/recuperar`;

/** Contas: 1 platform_admin (ator), 2 platform_admin (alvo), 3 admin, 4 professor, 5 aluno. */
async function criarCenario() {
  const ambiente = { ...process.env };
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.MFA_ENCRYPTION_KEY = MFA_KEY;
  let deslocamentoMs = 0;
  const relogio = jest
    .spyOn(Date, 'now')
    .mockImplementation(() => new Date().getTime() + deslocamentoMs);

  const senha = await bcrypt.hash(SENHA, 4);
  const segredos = new Map<number, string>();
  const comMfa = (id: number, role: Role, extra: Partial<Usuario> = {}) => {
    const segredo = generateTotpSecret();
    segredos.set(id, segredo);
    return contaDeTeste({
      id,
      role,
      email: `conta${id}@example.test`,
      username: `conta${id}`,
      password: senha,
      empresa_id: EMPRESA,
      mfa_secret_encrypted: encryptMfaSecret(segredo, MFA_KEY),
      mfa_enabled_at: new Date(),
      mfa_recovery_codes: ['hash-antigo'],
      mfa_reset_required: false,
      ...extra,
    });
  };
  const contas = new Map<number, Usuario>([
    [1, comMfa(1, Role.PLATFORM_ADMIN)],
    [2, comMfa(2, Role.PLATFORM_ADMIN)],
    [3, comMfa(3, Role.ADMIN)],
    [4, comMfa(4, Role.TEACHER)],
    [5, comMfa(5, Role.USER)],
  ]);

  const store = new FakeMfaStore(contas);
  const redis = new FakeRedis();
  const attempts = new FakeAttempts();
  const emails: { to: string; token: string; minutes: number }[] = [];
  const email = {
    sendMfaRecovery: jest.fn((to: string, token: string, minutes: number) => {
      emails.push({ to, token, minutes });
      return Promise.resolve();
    }),
  };
  const events = { emit: jest.fn() };
  const usuarioService = {
    getUsuarioByLoginIdentifier: (identifier: string) =>
      Promise.resolve(
        [...contas.values()].find((conta) => conta.email === identifier),
      ),
    getUsuarioById: (id: number) => Promise.resolve(contas.get(id)),
    getUsuarioDados: (id: number) =>
      Promise.resolve({ userId: id, role: contas.get(id)?.role }),
  };

  const module = await Test.createTestingModule({
    imports: [JwtModule.register({ global: true, secret: JWT_SECRET })],
    controllers: [
      AuthController,
      MfaController,
      MfaRecoveryController,
      MfaRecoveryAdminController,
    ],
    providers: [
      AuthService,
      MfaService,
      MfaRecoveryService,
      { provide: MfaStore, useValue: store },
      { provide: RedisService, useValue: redis },
      { provide: LoginAttemptsService, useValue: attempts },
      { provide: UsuarioService, useValue: usuarioService },
      { provide: RegistrationService, useValue: {} },
      { provide: EmailService, useValue: email },
      { provide: EventEmitter2, useValue: events },
      {
        provide: ConfigService,
        useValue: { get: (key: string) => process.env[key] },
      },
      // Sessão de teste: o cabeçalho escolhe a conta; rotas públicas passam direto.
      {
        provide: APP_GUARD,
        inject: [Reflector],
        useFactory: (reflector: Reflector) => ({
          canActivate(context: ExecutionContext) {
            if (
              reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
                context.getHandler(),
                context.getClass(),
              ])
            )
              return true;
            const request = context.switchToHttp().getRequest<{
              user?: unknown;
              headers: Record<string, string>;
            }>();
            const conta = contas.get(Number(request.headers['x-fixture-user']));
            if (!conta) return false;
            request.user = { userId: conta.id, role: conta.role };
            return true;
          },
        }),
      },
      { provide: APP_GUARD, useClass: RolesGuard },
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

  const codigoDe = (id: number) =>
    totpCode(base32Decode(segredos.get(id)!), Date.now());
  const resetar = (ator: number, alvo: number, code: string, empresa?: number) =>
    app.inject({
      method: 'POST',
      url: URL_RESET(alvo, empresa),
      payload: { code },
      headers: { 'x-fixture-user': String(ator) },
    });
  const entrar = (email: string) =>
    app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { identifier: email, password: SENHA },
    });
  const abrirLink = (token: string, identifier: string, password = SENHA) =>
    app.inject({
      method: 'POST',
      url: '/auth/mfa/recovery',
      payload: { token, identifier, password },
    });
  const desafioDe = (res: { cookies: { name: string; value: string }[] }) =>
    res.cookies.find((item) => item.name === MFA_CHALLENGE_COOKIE)?.value;
  const comDesafio = (url: string, desafio: string, payload?: object) =>
    app.inject({
      method: 'POST',
      url,
      payload: payload as never,
      headers: { cookie: `${MFA_CHALLENGE_COOKIE}=${desafio}` },
    });

  return {
    app,
    contas,
    store,
    attempts,
    emails,
    email,
    events,
    codigoDe,
    resetar,
    entrar,
    abrirLink,
    desafioDe,
    comDesafio,
    avancar: (segundos: number) => {
      deslocamentoMs += segundos * 1000;
    },
    encerrar: async () => {
      relogio.mockRestore();
      await app.close();
      process.env = ambiente;
    },
  };
}

type Cenario = Awaited<ReturnType<typeof criarCenario>>;

describe('Recuperar MFA pelo console (HTTP)', () => {
  let c: Cenario;

  beforeEach(async () => {
    c = await criarCenario();
  });

  afterEach(async () => {
    await c.encerrar();
  });

  const alvoIntacto = () => {
    const alvo = c.contas.get(2)!;
    expect(alvo.mfa_enabled_at).not.toBeNull();
    expect(alvo.mfa_secret_encrypted).not.toBeNull();
    expect(alvo.mfa_reset_required).toBe(false);
    expect(alvo.session_version).toBe(0);
    expect(c.email.sendMfaRecovery).not.toHaveBeenCalled();
    expect(c.store.auditorias).toEqual([]);
  };

  describe('permissão', () => {
    it.each([
      ['admin da escola', 3],
      ['professor', 4],
      ['aluno', 5],
    ])('%s recebe 403 e nada muda', async (_papel, ator) => {
      const res = await c.resetar(ator, 2, c.codigoDe(ator));
      expect(res.statusCode).toBe(403);
      alvoIntacto();
    });

    it('sem sessão recebe 403', async () => {
      const res = await c.app.inject({
        method: 'POST',
        url: URL_RESET(2),
        payload: { code: '123456' },
      });
      expect(res.statusCode).toBe(403);
      alvoIntacto();
    });

    it('platform_admin não recupera o próprio MFA', async () => {
      const res = await c.resetar(1, 1, c.codigoDe(1));
      expect(res.statusCode).toBe(400);
      expect(c.contas.get(1)!.mfa_enabled_at).not.toBeNull();
      expect(c.email.sendMfaRecovery).not.toHaveBeenCalled();
    });

    it('alvo de outra empresa responde 404', async () => {
      const res = await c.resetar(1, 2, c.codigoDe(1), 99);
      expect(res.statusCode).toBe(404);
      alvoIntacto();
    });
  });

  describe('código MFA do platform_admin', () => {
    it('código errado responde 400 (não 401), conta tentativa e não altera o alvo', async () => {
      const certo = c.codigoDe(1);
      const errado = certo === '000000' ? '111111' : '000000';
      const res = await c.resetar(1, 2, errado);
      expect(res.statusCode).toBe(400);
      expect(res.json<{ code: string }>().code).toBe('mfa_code_invalid');
      expect(c.attempts.reservas).toContain(loginSubject('', 1));
      alvoIntacto();
    });

    it('código em formato inválido é recusado pela validação', async () => {
      const res = await c.resetar(1, 2, 'abc');
      expect(res.statusCode).toBe(400);
      alvoIntacto();
    });

    it('código do próprio alvo não serve para o ator', async () => {
      const doAlvo = c.codigoDe(2);
      if (doAlvo === c.codigoDe(1)) return;
      const res = await c.resetar(1, 2, doAlvo);
      expect(res.statusCode).toBe(400);
      alvoIntacto();
    });

    it('o mesmo código não vale duas vezes (antirreplay)', async () => {
      const code = c.codigoDe(1);
      expect((await c.resetar(1, 2, code)).statusCode).toBe(200);
      c.avancar(61);
      const res = await c.resetar(1, 2, code);
      expect(res.statusCode).toBe(400);
    });
  });

  describe('fluxo feliz', () => {
    it('reseta, bloqueia o login por senha, recadastra pelo link e gasta o link', async () => {
      const res = await c.resetar(1, 2, c.codigoDe(1));
      expect(res.statusCode).toBe(200);
      expect(res.json<{ expiresInMinutes: number }>().expiresInMinutes).toBe(
        MFA_RECOVERY_MINUTES,
      );

      // Reset: fator antigo apagado, conta presa à recuperação, sessões derrubadas.
      const alvo = c.contas.get(2)!;
      expect(alvo.mfa_enabled_at).toBeNull();
      expect(alvo.mfa_secret_encrypted).toBeNull();
      expect(alvo.mfa_recovery_codes).toBeNull();
      expect(alvo.mfa_reset_required).toBe(true);
      expect(alvo.session_version).toBe(1);
      expect(c.store.auditorias).toEqual([
        { acao: 'usuario.mfa_recuperacao_iniciada', ator_id: 1, alvo_id: 2 },
      ]);
      expect(c.events.emit).toHaveBeenCalledWith('auth.sessions.revoked', {
        userId: 2,
        sessionVersion: 1,
      });
      expect(c.events.emit).toHaveBeenCalledWith(
        NOTIFICATION_EVENTS.mfaAlterado,
        { usuarioId: 2, ativado: false, origem: 'recuperacao' },
      );

      // E-mail: só o hash do token fica no banco.
      expect(c.emails).toHaveLength(1);
      const { to, token } = c.emails[0];
      expect(to).toBe('conta2@example.test');
      expect(alvo.mfa_reset_token_hash).not.toBe(token);

      // Senha sozinha não entra nem abre o cadastro do MFA.
      const login = await c.entrar('conta2@example.test');
      expect(login.statusCode).toBe(200);
      expect(login.json()).toMatchObject({ requiresMfaRecovery: true });
      expect(c.desafioDe(login)).toBeUndefined();

      // Link com senha errada: 401 e tentativa contada.
      const semSenha = await c.abrirLink(token, 'conta2@example.test', 'errada');
      expect(semSenha.statusCode).toBe(401);

      // Link certo: desafio de cadastro; segue o enrollment que já existe.
      const aberto = await c.abrirLink(token, 'conta2@example.test');
      expect(aberto.statusCode).toBe(200);
      expect(aberto.json()).toMatchObject({ mfaSetupRequired: true });
      const desafio = c.desafioDe(aberto)!;
      expect(desafio).toBeTruthy();
      const setup = await c.comDesafio('/auth/mfa/setup', desafio);
      expect(setup.statusCode).toBe(200);
      const { secret } = setup.json<{ secret: string }>();
      const verify = await c.comDesafio('/auth/mfa/verify', desafio, {
        code: totpCode(base32Decode(secret), Date.now()),
      });
      expect(verify.statusCode).toBe(200);
      expect(verify.cookies.some((item) => item.name === 'token')).toBe(true);
      expect(
        verify.json<{ recoveryCodes: string[] }>().recoveryCodes,
      ).not.toHaveLength(0);

      expect(alvo.mfa_enabled_at).not.toBeNull();
      expect(alvo.mfa_reset_required).toBe(false);
      expect(alvo.mfa_reset_token_hash).toBeNull();
      expect(c.store.auditorias.map((item) => item.acao)).toEqual([
        'usuario.mfa_recuperacao_iniciada',
        'usuario.mfa_recuperacao_concluida',
      ]);

      // Link já usado.
      const deNovo = await c.abrirLink(token, 'conta2@example.test');
      expect(deNovo.statusCode).toBe(410);
      expect(deNovo.json<{ code: string }>().code).toBe('mfa_recovery_invalid');

      // Login volta ao normal: pede o código do app novo.
      const depois = await c.entrar('conta2@example.test');
      expect(depois.json()).toMatchObject({
        requiresMfa: true,
        mfaSetupRequired: false,
      });
    });

    it('um desafio de antes do reset não serve para recadastrar', async () => {
      const antes = c.desafioDe(await c.entrar('conta2@example.test'))!;
      expect((await c.resetar(1, 2, c.codigoDe(1))).statusCode).toBe(200);
      const setup = await c.comDesafio('/auth/mfa/setup', antes);
      expect(setup.statusCode).toBe(401);
    });
  });

  describe('token do link', () => {
    it('expirado responde 410 e a conta segue bloqueada', async () => {
      await c.resetar(1, 2, c.codigoDe(1));
      const { token } = c.emails[0];
      c.avancar(MFA_RECOVERY_MINUTES * 60 + 1);
      const res = await c.abrirLink(token, 'conta2@example.test');
      expect(res.statusCode).toBe(410);
      expect(c.desafioDe(res)).toBeUndefined();
      expect(
        (await c.entrar('conta2@example.test')).json(),
      ).toMatchObject({ requiresMfaRecovery: true });
    });

    it('token de outro reset (substituído) responde 410', async () => {
      await c.resetar(1, 2, c.codigoDe(1));
      const primeiro = c.emails[0].token;
      c.avancar(61);
      expect((await c.resetar(1, 2, c.codigoDe(1))).statusCode).toBe(200);
      const res = await c.abrirLink(primeiro, 'conta2@example.test');
      expect(res.statusCode).toBe(410);
      expect(
        (await c.abrirLink(c.emails[1].token, 'conta2@example.test'))
          .statusCode,
      ).toBe(200);
    });

    it('token de uma conta não abre outra', async () => {
      await c.resetar(1, 2, c.codigoDe(1));
      const res = await c.abrirLink(c.emails[0].token, 'conta1@example.test');
      expect(res.statusCode).toBe(410);
    });
  });

  describe('limites', () => {
    it('reenvio para o mesmo alvo antes de 1 minuto responde 429', async () => {
      expect((await c.resetar(1, 2, c.codigoDe(1))).statusCode).toBe(200);
      c.avancar(31);
      const res = await c.resetar(1, 2, c.codigoDe(1));
      expect(res.statusCode).toBe(429);
      expect(c.emails).toHaveLength(1);
    });

    it('falha no envio do e-mail responde 503, mas o reset continua valendo', async () => {
      c.email.sendMfaRecovery.mockRejectedValueOnce(new Error('resend fora'));
      const res = await c.resetar(1, 2, c.codigoDe(1));
      expect(res.statusCode).toBe(503);
      expect(c.contas.get(2)!.mfa_reset_required).toBe(true);
      expect(c.contas.get(2)!.mfa_enabled_at).toBeNull();
    });
  });
});
