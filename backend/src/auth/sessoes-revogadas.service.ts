import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { RedisService } from '../redis/redis.service';
import { sessionTokenHash } from './session';

/** Por quanto tempo vale a resposta "não revogada" do Redis. */
const VALIDADE_MS = 30_000;
/** Lembrança local da revogação: maior que a validade, para cobrir consultas em andamento. */
const LEMBRAR_REVOGADA_MS = 2 * VALIDADE_MS;
const MAX_SESSOES = 5000;

function validadeMs(): number {
  const valor = Number(process.env.AUTH_REVOCATION_CACHE_TTL_MS ?? VALIDADE_MS);
  return Number.isFinite(valor) && valor > 0 ? Math.min(valor, VALIDADE_MS) : 0;
}

/**
 * Diz se o token foi encerrado (logout). O Redis guarda a lista; perguntar a ele em toda
 * requisição custava uma ida e volta de rede. Um logout neste processo vale na hora, pelo
 * evento. Em outro processo (ex.: durante a troca de versão num deploy) vale em até 30 s.
 * AUTH_REVOCATION_CACHE_TTL_MS=0 volta a consultar sempre.
 */
@Injectable()
export class SessoesRevogadasService {
  /** hash do token → até quando a resposta "não revogada" vale. */
  private readonly liberadas = new Map<string, number>();
  private readonly revogadas = new Map<string, number>();

  constructor(private readonly redis: RedisService) {}

  @OnEvent('auth.session.revoked')
  aoRevogar(evento: { tokenHash?: string }): void {
    if (!evento?.tokenHash) return;
    const agora = Date.now();
    this.liberadas.delete(evento.tokenHash);
    for (const [hash, ate] of this.revogadas)
      if (ate <= agora) this.revogadas.delete(hash);
    this.revogadas.set(evento.tokenHash, agora + LEMBRAR_REVOGADA_MS);
  }

  async revogada(token: string): Promise<boolean> {
    const hash = sessionTokenHash(token);
    if (this.revogadaAqui(hash)) return true;
    if ((this.liberadas.get(hash) ?? 0) > Date.now()) return false;

    const respostas = await this.redis.mget([
      `session-revoked:${hash}`,
      `blacklist:${token}`,
    ]);
    // O logout pode ter chegado enquanto o Redis respondia.
    if (respostas.some(Boolean) || this.revogadaAqui(hash)) return true;

    const validade = validadeMs();
    if (validade) {
      if (this.liberadas.size >= MAX_SESSOES) this.liberadas.clear();
      this.liberadas.set(hash, Date.now() + validade);
    }
    return false;
  }

  private revogadaAqui(hash: string): boolean {
    return (this.revogadas.get(hash) ?? 0) > Date.now();
  }
}
