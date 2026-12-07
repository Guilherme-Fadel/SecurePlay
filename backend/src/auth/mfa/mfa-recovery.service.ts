import {
  BadRequestException,
  ConflictException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createHash, randomBytes } from 'node:crypto';
import { NOTIFICATION_EVENTS } from '../../notification/notification-events';
import { EmailService } from '../../registration/email.service';
import { AuthService } from '../auth.service';
import { LoginAttemptsService } from '../login-attempts.service';
import { Role } from '../roles.enum';
import { MfaService } from './mfa.service';
import { MfaStore } from './mfa.store';
import { PAPEIS_DE_GESTAO } from '../permissoes';

/** Validade do link de recuperação do MFA. */
export const MFA_RECOVERY_MINUTES = 60;
/** Intervalo mínimo entre dois envios do link para a mesma conta. */
export const MFA_RECOVERY_RESEND_COOLDOWN_MS = 60_000;

export const MFA_RECOVERY_LINK_INVALID = {
  message:
    'Link de recuperação inválido ou expirado. Peça um novo à gestão da plataforma.',
  code: 'mfa_recovery_invalid',
} as const;

const MANAGEMENT_ROLES: readonly Role[] = PAPEIS_DE_GESTAO;

export function hashRecoveryToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Recuperação do MFA acionada pela gestão da plataforma:
 * 1. `reset`: o platform_admin confirma com o próprio código; o MFA do alvo é apagado,
 *    a conta fica presa à recuperação (login com senha recusado), as sessões caem e o
 *    alvo recebe um link de uso único.
 * 2. `start`: pelo link, o titular confirma e-mail e senha e recebe o desafio de cadastro
 *    do MFA. O cadastro concluído gasta o link e libera a conta.
 */
@Injectable()
export class MfaRecoveryService {
  private readonly logger = new Logger(MfaRecoveryService.name);

  constructor(
    private readonly mfa: MfaService,
    private readonly store: MfaStore,
    private readonly auth: AuthService,
    private readonly email: EmailService,
    private readonly attempts: LoginAttemptsService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  async reset(input: {
    actorId: number;
    empresaId: number;
    targetId: number;
    code: string;
  }): Promise<{ message: string; expiresInMinutes: number }> {
    const { actorId, empresaId, targetId, code } = input;
    if (actorId === targetId)
      throw new BadRequestException(
        'Você não pode recuperar a sua própria verificação em duas etapas. Peça a outra pessoa da gestão da plataforma.',
      );
    // Primeiro o código de quem pede: sem ele nada é lido nem alterado do alvo.
    await this.mfa.confirmActorCode(actorId, code);

    const target = await this.store.load(targetId);
    if (!target || target.empresa_id !== empresaId)
      throw new NotFoundException('Usuário não encontrado nesta empresa');
    if (!target.active)
      throw new ConflictException('Reative a conta antes de recuperar o MFA.');
    if (!MANAGEMENT_ROLES.includes(target.role))
      throw new ConflictException(
        'Só contas de gestão usam verificação em duas etapas.',
      );
    if (!target.mfa_enabled_at && !target.mfa_reset_required)
      throw new ConflictException(
        'Esta conta não tem verificação em duas etapas ativa.',
      );
    if (!target.email || !target.email_verified_at)
      throw new ConflictException(
        'A conta precisa de um e-mail confirmado para receber o link.',
      );
    if (this.recentlySent(target.mfa_reset_expires_at))
      throw new HttpException(
        'Um link acabou de ser enviado. Aguarde um minuto antes de reenviar.',
        HttpStatus.TOO_MANY_REQUESTS,
      );

    const token = randomBytes(32).toString('base64url');
    const sessionVersion = await this.store.resetForRecovery({
      actorId,
      empresaId,
      targetId,
      tokenHash: hashRecoveryToken(token),
      expiresAt: new Date(Date.now() + MFA_RECOVERY_MINUTES * 60_000),
    });
    if (sessionVersion === null)
      throw new ConflictException(
        'A conta mudou durante a recuperação. Atualize a página e tente de novo.',
      );
    this.logger.log(
      `Recuperação de MFA iniciada: ator ${actorId}, alvo ${targetId}`,
    );
    this.events?.emit('auth.sessions.revoked', {
      userId: targetId,
      sessionVersion,
    });
    this.events?.emit(NOTIFICATION_EVENTS.mfaAlterado, {
      usuarioId: targetId,
      ativado: false,
      origem: 'recuperacao',
    });

    try {
      await this.email.sendMfaRecovery(
        target.email,
        token,
        MFA_RECOVERY_MINUTES,
      );
    } catch {
      // O fator antigo já foi apagado e continua apagado; a gestão reenvia o link.
      throw new ServiceUnavailableException(
        'A verificação em duas etapas foi redefinida, mas o e-mail não foi enviado. Tente reenviar em um minuto.',
      );
    }
    return {
      message: `Verificação em duas etapas redefinida. Enviamos ao usuário um link de uso único, válido por ${MFA_RECOVERY_MINUTES} minutos.`,
      expiresInMinutes: MFA_RECOVERY_MINUTES,
    };
  }

  /**
   * Abre o recadastro pelo link: confere identificador e senha (com o bloqueio do login),
   * depois o token. Devolve o desafio de cadastro do MFA; o link só é gasto quando o
   * cadastro termina, então um desafio expirado pode ser refeito enquanto o link valer.
   */
  async start(input: { token: string; identifier: string; password: string }) {
    const { user, attemptSubject } = await this.auth.verifyCredentials(
      input.identifier,
      input.password,
    );
    const account = await this.store.load(user.id);
    if (
      !account?.mfa_reset_required ||
      !account.mfa_reset_token_hash ||
      account.mfa_reset_token_hash !== hashRecoveryToken(input.token) ||
      !account.mfa_reset_expires_at ||
      new Date(account.mfa_reset_expires_at).getTime() <= Date.now()
    )
      throw new GoneException({ ...MFA_RECOVERY_LINK_INVALID });
    this.mfa.assertConfigured();
    if (!this.mfa.appliesTo(account))
      throw new GoneException({ ...MFA_RECOVERY_LINK_INVALID });
    // Senha certa não gasta tentativa: o que conta agora é o código do cadastro.
    await this.attempts.refund(attemptSubject);
    return this.mfa.issueChallenge(account);
  }

  private recentlySent(expiresAt: Date | null | undefined): boolean {
    if (!expiresAt) return false;
    const sentAt =
      new Date(expiresAt).getTime() - MFA_RECOVERY_MINUTES * 60_000;
    return Date.now() - sentAt < MFA_RECOVERY_RESEND_COOLDOWN_MS;
  }
}
