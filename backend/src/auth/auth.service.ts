import { SESSAO_EMITIDA_EVENT } from '../usuario/acesso-usuario.service';
import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsuarioService } from '../usuario/usuario.service';
import { LoginDto } from '../usuario/dto/login.dto';
import { RedisService } from '../redis/redis.service';
import { calcTokenTtl } from '../common/utils/token.utils';
import { ConfigService } from '@nestjs/config';
import { RegistrationService } from '../registration/registration.service';
import { Role } from './roles.enum';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ChangePasswordDto } from './dto/change-password.dto';
import { sessionPayload, sessionTokenHash } from './session';
import { LoginAttemptsService, loginSubject } from './login-attempts.service';
import { MfaService } from './mfa/mfa.service';
import type { Usuario } from '../usuario/usuario.entity';
import { NOTIFICATION_EVENTS } from '../notification/notification-events';
import { senhaUtilizavel } from './senha-inutilizavel';

/** Hash bcrypt (custo 10, igual ao das contas) de um texto aleatório descartado. */
export const TIMING_DUMMY_HASH =
  '$2b$10$Yi9abbrr2oaTtgs.vbaSpuh6hIz8DD4cGuGhNNhamxLz1hTJuOTVG';

export const MFA_RECOVERY_LOGIN_MESSAGE =
  'A verificação em duas etapas desta conta foi redefinida. Use o link enviado ao seu e-mail para cadastrá-la de novo.';

@Injectable()
export class AuthService {
  constructor(
    private readonly usuarioService: UsuarioService,
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
    private readonly registrationService: RegistrationService,
    private readonly events: EventEmitter2,
    private readonly loginAttempts: LoginAttemptsService,
    @Optional() private readonly mfa?: MfaService,
  ) {}

  get cookieOptions() {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    const configuredSameSite = this.configService
      .get<string>('COOKIE_SAME_SITE')
      ?.trim()
      .toLowerCase();
    const sameSite =
      configuredSameSite === 'strict' ||
      configuredSameSite === 'lax' ||
      configuredSameSite === 'none'
        ? configuredSameSite
        : isProduction
          ? 'none'
          : 'lax';
    const domain = this.configService.get<string>('COOKIE_DOMAIN')?.trim();

    return {
      httpOnly: true,
      secure: isProduction || sameSite === 'none',
      sameSite,
      path: '/',
      maxAge: 2 * 60 * 60,
      ...(domain ? { domain } : {}),
    } as const;
  }

  /** Mesmas opções do cookie de sessão, com a validade do desafio de MFA (em segundos). */
  challengeCookieOptions(ttlSeconds: number) {
    return { ...this.cookieOptions, maxAge: ttlSeconds };
  }

  get cookieClearOptions() {
    return { ...this.cookieOptions, maxAge: undefined };
  }

  /**
   * Confere identificador e senha com bloqueio por conta: a tentativa é reservada
   * (contada) antes do bcrypt, então rajadas paralelas não furam o limite e, durante
   * o bloqueio, nem a senha certa entra. Identificador sem conta segue a mesma regra.
   * O contador só é zerado quando uma sessão é emitida (`signIn` ou `mfa/verify`).
   */
  async verifyCredentials(identifier: string, password: string) {
    const user =
      await this.usuarioService.getUsuarioByLoginIdentifier(identifier);
    const attemptSubject = loginSubject(identifier, user?.id);
    await this.loginAttempts.reserveAttempt(attemptSubject);

    // Conta inexistente, inativa ou ainda sem senha (`senhaInutilizavel`) também paga
    // um bcrypt, contra o hash fictício, para o tempo não revelar qual é o caso.
    const usable = !!user?.active && senhaUtilizavel(user.password);
    const matches = await bcrypt.compare(
      password,
      usable ? user.password : TIMING_DUMMY_HASH,
    );
    const valid = usable && matches;
    if (!user || !valid)
      throw new UnauthorizedException('Usuário ou senha inválidos');
    return { user, attemptSubject };
  }

  async signIn(dto: LoginDto) {
    const identifier = dto.identifier ?? dto.email ?? '';
    const { password } = dto;

    if (!identifier || !password) {
      throw new UnauthorizedException('Identificador ou senha não fornecidos');
    }

    const { user, attemptSubject } = await this.verifyCredentials(
      identifier,
      password,
    );
    return this.completeSignIn(user, attemptSubject);
  }

  /**
   * Etapas depois da identidade confirmada (senha ou login pela escola): e-mail a
   * confirmar, senha a definir, MFA redefinido, desafio de MFA ou sessão. Sem
   * `attemptSubject` (login externo) o contador de tentativas não é tocado.
   */
  async completeSignIn(user: Usuario, attemptSubject?: string) {
    if (this.pendingEmailVerification(user)) {
      await this.registrationService.startPlatformAdminVerification(user);
      return {
        requiresEmailVerification: true,
        email: user.email,
        message: 'Confira seu e-mail para confirmar o acesso administrativo.',
      };
    }

    if (user.password_change_required) {
      return {
        requiresPasswordSetup: true,
        email: user.email,
        message:
          'Defina sua senha pelo link enviado ao seu e-mail antes de entrar.',
      };
    }

    if (user.mfa_reset_required) {
      // MFA redefinido pela gestão: a senha sozinha não abre sessão nem o cadastro do
      // app autenticador. O recadastro só começa pelo link de recuperação do e-mail.
      if (attemptSubject) await this.loginAttempts.refund(attemptSubject);
      return {
        requiresMfaRecovery: true,
        message: MFA_RECOVERY_LOGIN_MESSAGE,
      };
    }

    this.mfa?.assertAvailableFor(user);

    if (this.mfa?.appliesTo(user)) {
      // A senha certa não deve gastar tentativa: o que conta é o código do MFA, que
      // continua reservando no mesmo contador. Não zera nada (nem o bloqueio).
      if (attemptSubject) await this.loginAttempts.refund(attemptSubject);
      const challenge = this.mfa.issueChallenge(user);
      return {
        requiresMfa: true,
        mfaSetupRequired: !user.mfa_enabled_at,
        challengeToken: challenge.token,
        challengeTtlSeconds: challenge.ttlSeconds,
        message: user.mfa_enabled_at
          ? 'Informe o código do aplicativo autenticador para entrar.'
          : 'Cadastre o aplicativo autenticador para concluir o acesso.',
      };
    }

    const token = this.createSessionToken(user);
    if (attemptSubject) await this.loginAttempts.reset(attemptSubject);

    return {
      token,
      userId: user.id,
      nome: user.name,
      message: 'Login realizado com sucesso',
    };
  }

  /**
   * Sessão logo depois da senha inicial definida pelo link do e-mail (cadastro ou
   * convite). Quem usa MFA (gestão) não recebe sessão nem desafio aqui: entra pelo
   * login normal, com senha e app autenticador. Devolve `null` nesses casos.
   */
  async signInAfterPasswordSetup(userId: number) {
    const user = await this.usuarioService.getUsuarioById(userId);
    if (!user?.active || this.mfa?.appliesTo(user)) return null;
    const result = await this.completeSignIn(user);
    return result.token ? result : null;
  }

  /** Conta de platform_admin que ainda precisa confirmar o e-mail. */
  private pendingEmailVerification(user: Usuario): boolean {
    return (
      user.role === Role.PLATFORM_ADMIN &&
      !!user.email_verification_required &&
      !user.email_verified_at
    );
  }

  /** Sessão emitida no login, na confirmação do MFA e na troca de senha. */
  createSessionToken(
    user: Pick<Usuario, 'id' | 'email' | 'role' | 'session_version'>,
  ): string {
    const token = this.jwtService.sign(sessionPayload(user));
    this.events.emit(SESSAO_EMITIDA_EVENT, { userId: user.id });
    return token;
  }

  async signOut(token: string | undefined) {
    if (!token) {
      return { message: 'Logout realizado com sucesso' };
    }

    const decoded = await this.jwtService.verifyAsync<{
      exp: number;
      sub?: number;
    }>(token);
    if (!Number.isSafeInteger(decoded.exp))
      throw new UnauthorizedException('Sessão inválida');
    const ttl = calcTokenTtl(decoded.exp);

    if (ttl > 0) {
      // Hash canônico primeiro; chave raw apenas para compatibilidade HTTP antiga.
      await this.redisService.eval(
        "redis.call('SET', KEYS[1], '1', 'EX', ARGV[1]); redis.call('SET', KEYS[2], '1', 'EX', ARGV[1]); return 1",
        [`session-revoked:${sessionTokenHash(token)}`, `blacklist:${token}`],
        [ttl],
      );
    }

    this.events.emit('auth.session.revoked', {
      tokenHash: sessionTokenHash(token),
    });
    await this.revokeEverywhereIfConfigured(decoded.sub);

    return { message: 'Logout realizado com sucesso' };
  }

  /**
   * D5: com LOGOUT_REVOKES_ALL_SESSIONS=true, o logout também incrementa session_version,
   * encerrando todas as sessões da conta. Assim a revogação vale mesmo se o Redis perder os
   * dados. Sem a variável, o logout encerra só a sessão atual (Redis), como antes.
   */
  private async revokeEverywhereIfConfigured(userId: number | undefined) {
    if (process.env.LOGOUT_REVOKES_ALL_SESSIONS?.trim() !== 'true') return;
    if (!Number.isSafeInteger(userId)) return;
    const sessionVersion = await this.usuarioService.revokeAllSessions(userId!);
    if (sessionVersion === null) return;
    this.events.emit('auth.sessions.revoked', { userId, sessionVersion });
  }

  async changePassword(
    userId: number,
    dto: ChangePasswordDto,
    expectedVersion: number,
  ) {
    const user = await this.usuarioService.changePassword(
      userId,
      dto,
      expectedVersion,
    );
    this.events.emit('auth.sessions.revoked', {
      userId,
      sessionVersion: user.session_version,
    });
    this.events.emit(NOTIFICATION_EVENTS.senhaAlterada, {
      usuarioId: userId,
      origem: 'perfil',
    });
    return {
      token: this.jwtService.sign(sessionPayload(user)),
      message: 'Senha alterada com sucesso',
    };
  }
}
