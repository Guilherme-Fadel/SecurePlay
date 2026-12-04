import { Inject, Injectable } from '@nestjs/common';
import { IsNull, Repository } from 'typeorm';
import { AdminAuditEvent } from '../../admin/entities/admin-audit-event.entity';
import { Usuario } from '../../usuario/usuario.entity';

/** Conta com os campos de MFA que normalmente não saem do banco (`select: false`). */
export type MfaAccount = Usuario;

export interface MfaRecoveryReset {
  actorId: number;
  empresaId: number;
  targetId: number;
  tokenHash: string;
  expiresAt: Date;
}

/** Acesso aos campos de MFA da conta. Leitura sempre com `addSelect` explícito. */
@Injectable()
export class MfaStore {
  constructor(
    @Inject('USUARIO_REPOSITORY')
    private readonly usuarios: Repository<Usuario>,
  ) {}

  async load(id: number): Promise<MfaAccount | null> {
    return this.usuarios
      .createQueryBuilder('u')
      .addSelect('u.mfa_secret_encrypted')
      .addSelect('u.mfa_recovery_codes')
      .addSelect('u.mfa_reset_token_hash')
      .addSelect('u.mfa_reset_expires_at')
      .where('u.id = :id', { id })
      .getOne();
  }

  /**
   * Reset feito pela gestão da plataforma, numa transação só: apaga segredo, códigos e
   * ativação, liga a recuperação com o token novo, derruba as sessões (session_version)
   * e grava a auditoria. Se a auditoria falhar, nada muda. Devolve a nova versão de
   * sessão, ou null se a conta mudou no meio (não está mais na empresa ou foi inativada).
   */
  async resetForRecovery(input: MfaRecoveryReset): Promise<number | null> {
    return this.usuarios.manager.transaction(async (manager) => {
      const repo = manager.getRepository(Usuario);
      const result = await repo
        .createQueryBuilder()
        .update(Usuario)
        .set({
          mfa_secret_encrypted: null,
          mfa_recovery_codes: null,
          mfa_enabled_at: null,
          mfa_reset_required: true,
          mfa_reset_token_hash: input.tokenHash,
          mfa_reset_expires_at: input.expiresAt,
          session_version: () => 'session_version + 1',
        })
        .where('id = :id AND empresa_id = :empresaId AND active = 1', {
          id: input.targetId,
          empresaId: input.empresaId,
        })
        .execute();
      if (!result.affected) return null;
      await manager.getRepository(AdminAuditEvent).save({
        empresa_id: input.empresaId,
        ator_id: input.actorId,
        acao: 'usuario.mfa_recuperacao_iniciada',
        alvo_tipo: 'usuario',
        alvo_id: input.targetId,
        detalhes: { expira_em: input.expiresAt.toISOString() },
      });
      const updated = await repo.findOne({
        where: { id: input.targetId },
        select: { id: true, session_version: true },
      });
      return updated?.session_version ?? null;
    });
  }

  /** Auditoria da conclusão: o próprio titular recadastrou o MFA pelo link. */
  async auditRecoveryCompleted(account: Usuario): Promise<void> {
    await this.usuarios.manager.getRepository(AdminAuditEvent).save({
      empresa_id: account.empresa_id,
      ator_id: account.id,
      acao: 'usuario.mfa_recuperacao_concluida',
      alvo_tipo: 'usuario',
      alvo_id: account.id,
      detalhes: null,
    });
  }

  /** Grava o segredo pendente; só vale enquanto o MFA não foi ativado. */
  async savePendingSecret(id: number, encrypted: string): Promise<boolean> {
    const result = await this.usuarios.update(
      { id, mfa_enabled_at: IsNull() },
      { mfa_secret_encrypted: encrypted },
    );
    return (result.affected ?? 0) > 0;
  }

  /**
   * Ativa o MFA e grava os hashes dos códigos de recuperação, só se o segredo cifrado
   * gravado ainda for o mesmo que validou o código (`usedEncryptedSecret`).
   */
  async activate(
    id: number,
    recoveryHashes: string[],
    usedEncryptedSecret: string,
  ): Promise<boolean> {
    const result = await this.usuarios.update(
      {
        id,
        mfa_enabled_at: IsNull(),
        mfa_secret_encrypted: usedEncryptedSecret,
      },
      {
        mfa_enabled_at: new Date(),
        mfa_recovery_codes: recoveryHashes,
        // Concluir o cadastro gasta o link de recuperação (uso único).
        mfa_reset_required: false,
        mfa_reset_token_hash: null,
        mfa_reset_expires_at: null,
      },
    );
    return (result.affected ?? 0) > 0;
  }

  /** Remove o código da lista de uma vez só; devolve `false` se ele não estava lá. */
  async consumeRecoveryCode(id: number, hash: string): Promise<boolean> {
    const found = "JSON_SEARCH(mfa_recovery_codes, 'one', :hash)";
    const result = await this.usuarios
      .createQueryBuilder()
      .update(Usuario)
      .set({
        mfa_recovery_codes: () =>
          `JSON_REMOVE(mfa_recovery_codes, JSON_UNQUOTE(${found}))`,
      })
      .where(`id = :id AND ${found} IS NOT NULL`, { id, hash })
      .execute();
    return (result.affected ?? 0) > 0;
  }
}
