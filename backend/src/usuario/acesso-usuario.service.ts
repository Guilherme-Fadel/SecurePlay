import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { erroParaLog } from '../common/utils/erro-log';

export const SESSAO_EMITIDA_EVENT = 'auth.session.created';
const INTERVALO_USO_MS = 5 * 60 * 1000;
const MAX_ENTRADAS = 10_000;

/**
 * Grava o último login e o último uso das contas. Nunca bloqueia a
 * requisição: falhas só vão para o log. O uso é gravado no máximo a cada
 * 5 minutos por conta (memória local + condição no UPDATE para várias
 * instâncias).
 */
@Injectable()
export class AcessoUsuarioService {
  private readonly logger = new Logger(AcessoUsuarioService.name);
  private readonly ultimaGravacao = new Map<number, number>();

  constructor(@Inject('DATA_SOURCE') private readonly dataSource: DataSource) {}

  @OnEvent(SESSAO_EMITIDA_EVENT)
  async registrarLogin({ userId }: { userId: number }) {
    if (!Number.isSafeInteger(userId)) return;
    this.ultimaGravacao.set(userId, Date.now());
    await this.executar(
      'UPDATE usuario SET last_login_at = NOW(6), last_seen_at = NOW(6) WHERE id = ?',
      [userId],
    );
  }

  registrarUso(userId: number) {
    const agora = Date.now();
    if (agora - (this.ultimaGravacao.get(userId) ?? 0) < INTERVALO_USO_MS)
      return;
    if (this.ultimaGravacao.size >= MAX_ENTRADAS) this.ultimaGravacao.clear();
    this.ultimaGravacao.set(userId, agora);
    void this.executar(
      `UPDATE usuario SET last_seen_at = NOW(6)
        WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < NOW(6) - INTERVAL 5 MINUTE)`,
      [userId],
    );
  }

  private async executar(sql: string, params: unknown[]) {
    try {
      await this.dataSource.query(sql, params);
    } catch (error) {
      this.logger.warn(`Último acesso não registrado: ${erroParaLog(error)}`);
    }
  }
}
