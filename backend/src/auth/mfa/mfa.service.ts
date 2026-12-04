import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { RedisService } from '../../redis/redis.service';
import { Usuario } from '../../usuario/usuario.entity';
import { NOTIFICATION_EVENTS } from '../../notification/notification-events';
import { LoginAttemptsService, loginSubject } from '../login-attempts.service';
import { Role } from '../roles.enum';
import { activeAccountSession } from '../session';
import { decryptMfaSecret, encryptMfaSecret } from './mfa-crypto';
import {
  MFA_CHALLENGE_INVALID,
  MFA_CHALLENGE_TTL_SECONDS,
  MFA_ENROLLMENT_TTL_SECONDS,
  readChallenge,
  signChallenge,
} from './mfa-challenge';
import { MfaStore } from './mfa.store';
import { generateRecoveryCodes, hashRecoveryCode } from './recovery-codes';
import { generateTotpSecret, otpauthUrl, verifyTotp } from './totp';

export interface MfaVerifyInput {
  code?: string;
  recoveryCode?: string;
}

export interface MfaVerifyResult {
  user: Usuario;
  recoveryCodes?: string[];
}

const REPLAY_TTL_SECONDS = 120;
/** Aceita o passo só se for maior que o último aceito (comparação e gravação juntas). */
const ACCEPT_STEP_SCRIPT =
  "local last = redis.call('GET', KEYS[1]); if last and tonumber(last) >= tonumber(ARGV[1]) then return 0 end; redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]); return 1";

const CODE_INVALID = {
  message: 'Código inválido.',
  code: 'mfa_code_invalid',
} as const;

/** Tamanho mínimo da chave de cifra do MFA. */
export const MFA_KEY_MIN_LENGTH = 32;

const MFA_UNAVAILABLE_MESSAGE =
  'Verificação em duas etapas indisponível no momento. Avise o suporte.';

/** Chave de cifra do MFA; ausente ou curta (< 32 caracteres) vale como sem chave. */
export function mfaEncryptionKey(): string | undefined {
  const key = process.env.MFA_ENCRYPTION_KEY?.trim();
  return key && key.length >= MFA_KEY_MIN_LENGTH ? key : undefined;
}

@Injectable()
export class MfaService {
  private readonly logger = new Logger(MfaService.name);

  constructor(
    private readonly store: MfaStore,
    private readonly jwt: JwtService,
    private readonly redis: RedisService,
    private readonly attempts: LoginAttemptsService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  /** O MFA vale para gestão e professores (acesso a dados de crianças) e só com a chave configurada. */
  appliesTo(user: Pick<Usuario, 'role'>): boolean {
    return !!mfaEncryptionKey() && this.appliesToRole(user.role);
  }

  private appliesToRole(role: Role): boolean {
    return (
      role === Role.ADMIN ||
      role === Role.TEACHER ||
      role === Role.PLATFORM_ADMIN
    );
  }

  /**
   * Gestão que já ativou o MFA não entra só com a senha se a chave estiver ausente ou
   * inválida: responde 503 e registra o erro (sem dados da conta). Quem não tem MFA
   * ativo e os alunos seguem como antes.
   */
  assertAvailableFor(user: Pick<Usuario, 'role' | 'mfa_enabled_at'>): void {
    if (mfaEncryptionKey() || !user.mfa_enabled_at) return;
    if (!this.appliesToRole(user.role)) return;
    this.logger.error(
      'MFA_ENCRYPTION_KEY ausente ou com menos de 32 caracteres: login de conta com MFA ativo recusado',
    );
    throw new ServiceUnavailableException(MFA_UNAVAILABLE_MESSAGE);
  }

  /** Ações administrativas que dependem do MFA exigem a chave configurada. */
  assertConfigured(): void {
    if (mfaEncryptionKey()) return;
    this.logger.error(
      'MFA_ENCRYPTION_KEY ausente ou com menos de 32 caracteres: recuperação de MFA recusada',
    );
    throw new ServiceUnavailableException(MFA_UNAVAILABLE_MESSAGE);
  }

  /**
   * Confirma uma ação sensível com o código atual do app autenticador de quem a pede.
   * Só TOTP (código de recuperação não vale), com antirreplay e o mesmo bloqueio por
   * conta do login. Código errado é 400 com `mfa_code_invalid` (401 encerraria a sessão).
   */
  async confirmActorCode(actorId: number, code: string): Promise<void> {
    this.assertConfigured();
    const actor = await this.store.load(actorId);
    if (!actor?.active || !actor.mfa_enabled_at)
      throw new ForbiddenException(
        'Ative a verificação em duas etapas na sua conta antes de usar esta ação.',
      );
    const subject = loginSubject('', actor.id);
    await this.attempts.reserveAttempt(subject);
    const step = this.totpStepFor(actor, code);
    if (step === null || !(await this.acceptStep(actor.id, step)))
      throw new BadRequestException({ ...CODE_INVALID });
    await this.attempts.reset(subject);
  }

  /** Desafio de 5 min para quem já tem MFA; 30 min no primeiro cadastro. */
  issueChallenge(
    user: Pick<Usuario, 'id' | 'session_version' | 'mfa_enabled_at'>,
  ): { token: string; ttlSeconds: number } {
    const ttlSeconds = user.mfa_enabled_at
      ? MFA_CHALLENGE_TTL_SECONDS
      : MFA_ENROLLMENT_TTL_SECONDS;
    const token = signChallenge(
      this.jwt,
      { sub: user.id, sessionVersion: user.session_version ?? 0 },
      ttlSeconds,
    );
    return { token, ttlSeconds };
  }

  /**
   * Segredo pendente para o aplicativo autenticador. Enquanto houver um pendente
   * legível, ele é reaproveitado (o QR já escaneado continua valendo); só gera novo
   * quando não há, ou quando não dá para decifrar. Devolve também um desafio novo,
   * para o prazo do cadastro contar a partir da exibição do QR (não vai no JSON).
   */
  async setup(challengeToken: unknown) {
    const account = await this.resolveAccount(challengeToken);
    if (account.mfa_enabled_at)
      throw new ConflictException(
        'A verificação em duas etapas já está ativa.',
      );
    let secret = this.pendingSecret(account);
    if (!secret) {
      secret = generateTotpSecret();
      const saved = await this.store.savePendingSecret(
        account.id,
        encryptMfaSecret(secret, this.key()),
      );
      if (!saved)
        throw new ConflictException(
          'A verificação em duas etapas já está ativa.',
        );
    }
    return {
      secret,
      otpauthUrl: otpauthUrl(
        account.email ?? account.username ?? String(account.id),
        secret,
      ),
      challenge: this.issueChallenge(account),
    };
  }

  /** Segredo pendente decifrado, ou null se não há ou está ilegível. */
  private pendingSecret(account: Usuario): string | null {
    if (!account.mfa_secret_encrypted) return null;
    try {
      return decryptMfaSecret(account.mfa_secret_encrypted, this.key());
    } catch {
      this.logger.warn(
        `Segredo MFA pendente ilegível para a conta ${account.id}`,
      );
      return null;
    }
  }

  async verify(
    challengeToken: unknown,
    input: MfaVerifyInput,
  ): Promise<MfaVerifyResult> {
    const { code, recoveryCode } = input;
    if (!code === !recoveryCode)
      throw new BadRequestException(
        'Informe o código do aplicativo ou um código de recuperação.',
      );
    const account = await this.resolveAccount(challengeToken);
    const subject = loginSubject('', account.id);
    await this.attempts.reserveAttempt(subject);

    const outcome: { ok: boolean; recoveryCodes?: string[] } =
      account.mfa_enabled_at
        ? await this.checkActive(account, code, recoveryCode)
        : await this.checkEnrollment(account, code, recoveryCode);
    // A tentativa já foi contada na reserva; só a sessão emitida zera o contador.
    if (!outcome.ok) throw new UnauthorizedException({ ...CODE_INVALID });
    await this.attempts.reset(subject);
    return { user: account, recoveryCodes: outcome.recoveryCodes };
  }

  private key(): string {
    const key = mfaEncryptionKey();
    if (!key) throw new UnauthorizedException({ ...MFA_CHALLENGE_INVALID });
    return key;
  }

  /** Desafio válido, MFA ligado e conta ainda ativa com a mesma versão de sessão. */
  private async resolveAccount(token: unknown): Promise<Usuario> {
    const challenge = readChallenge(this.jwt, token);
    const account = await this.store.load(challenge.sub);
    if (
      !mfaEncryptionKey() ||
      !account ||
      !this.appliesTo(account) ||
      !activeAccountSession(account, challenge.sessionVersion)
    )
      throw new UnauthorizedException({ ...MFA_CHALLENGE_INVALID });
    return account;
  }

  private totpStepFor(account: Usuario, code: string): number | null {
    if (!account.mfa_secret_encrypted) return null;
    try {
      const secret = decryptMfaSecret(account.mfa_secret_encrypted, this.key());
      return verifyTotp(secret, code);
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      this.logger.warn(`Segredo MFA ilegível para a conta ${account.id}`);
      return null;
    }
  }

  /** Primeira ativação: exige segredo pendente e código TOTP; devolve os códigos de recuperação. */
  private async checkEnrollment(
    account: Usuario,
    code: string | undefined,
    recoveryCode: string | undefined,
  ): Promise<{ ok: boolean; recoveryCodes?: string[] }> {
    if (recoveryCode || !code)
      throw new BadRequestException(
        'Conclua o cadastro com o código do aplicativo.',
      );
    if (!account.mfa_secret_encrypted)
      throw new ConflictException(
        'Gere o segredo antes de confirmar o código.',
      );
    const usedSecret = account.mfa_secret_encrypted;
    const step = this.totpStepFor(account, code);
    if (step === null || !(await this.acceptStep(account.id, step)))
      return { ok: false };
    const recoveryCodes = generateRecoveryCodes();
    // Só ativa se o segredo gravado ainda for o que validou o código (o setup pode ter trocado).
    const activated = await this.store.activate(
      account.id,
      recoveryCodes.map((item) => hashRecoveryCode(item, this.key())),
      usedSecret,
    );
    if (!activated)
      throw new ConflictException(
        'Não foi possível ativar a verificação em duas etapas. Gere o segredo novamente.',
      );
    if (account.mfa_reset_required) {
      this.logger.log(`Recuperação de MFA concluída pela conta ${account.id}`);
      await this.store
        .auditRecoveryCompleted(account)
        .catch(() =>
          this.logger.error(
            'Falha ao auditar a conclusão da recuperação de MFA',
          ),
        );
    }
    this.events?.emit(NOTIFICATION_EVENTS.mfaAlterado, {
      usuarioId: account.id,
      ativado: true,
    });
    return { ok: true, recoveryCodes };
  }

  /** MFA ativo: TOTP não reutilizado ou código de recuperação (uso único). */
  private async checkActive(
    account: Usuario,
    code: string | undefined,
    recoveryCode: string | undefined,
  ): Promise<{ ok: boolean }> {
    if (recoveryCode)
      return {
        ok: await this.store.consumeRecoveryCode(
          account.id,
          hashRecoveryCode(recoveryCode, this.key()),
        ),
      };
    const step = this.totpStepFor(account, code ?? '');
    return { ok: step !== null && (await this.acceptStep(account.id, step)) };
  }

  /** Antirreplay: recusa passo menor ou igual ao último aceito. Sem Redis, segue com aviso. */
  private async acceptStep(userId: number, step: number): Promise<boolean> {
    try {
      const result = await this.redis.eval(
        ACCEPT_STEP_SCRIPT,
        [`mfa-last-step:${userId}`],
        [step, REPLAY_TTL_SECONDS],
      );
      return Number(result) === 1;
    } catch {
      this.logger.warn('Redis indisponível; MFA seguindo sem antirreplay');
      return true;
    }
  }
}
