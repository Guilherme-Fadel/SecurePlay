import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { ACCOUNT_CHANGED_EVENT } from '../../auth/session';
import { RedisService } from '../../redis/redis.service';
import { Usuario } from '../../usuario/usuario.entity';
import { LgpdService } from './lgpd.service';
import { erroParaLog } from '../../common/utils/erro-log';

const INTERVALO_MS = 24 * 60 * 60 * 1000;
const PRIMEIRA_EXECUCAO_MS = 5 * 60 * 1000;
const TTL_TRAVA_MS = 23 * 60 * 60 * 1000;
const CHAVE_TRAVA = 'lock:retencao-lgpd';
const LOTE = 100;
const DIAS_CADASTRO_PENDENTE = 30;

/**
 * Retenção de dados: anonimiza alunos sem acesso há `RETENCAO_CONTA_INATIVA_DIAS`
 * dias (0 ou ausente = desligado) e apaga cadastros pendentes antigos. Uma única
 * instância roda por dia (trava no Redis).
 */
@Injectable()
export class RetencaoService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(RetencaoService.name);
  private timer?: NodeJS.Timeout;
  private primeira?: NodeJS.Timeout;

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly redis: RedisService,
    private readonly lgpd: LgpdService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.primeira = setTimeout(() => void this.rodar(), PRIMEIRA_EXECUCAO_MS);
    this.timer = setInterval(() => void this.rodar(), INTERVALO_MS);
    this.primeira.unref();
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.primeira) clearTimeout(this.primeira);
    if (this.timer) clearInterval(this.timer);
  }

  diasDeInatividade(): number {
    const dias = Number(this.config.get('RETENCAO_CONTA_INATIVA_DIAS') ?? 0);
    return Number.isFinite(dias) && dias >= 30 ? Math.floor(dias) : 0;
  }

  async rodar(): Promise<boolean> {
    try {
      const ok = await this.redis.acquireLease(
        CHAVE_TRAVA,
        randomUUID(),
        TTL_TRAVA_MS,
      );
      if (!ok) return false;
    } catch {
      this.logger.warn('Retenção LGPD: trava indisponível');
      return false;
    }
    try {
      const pendentes = await this.apagarCadastrosPendentes();
      const anonimizadas = await this.anonimizarContasInativas();
      this.logger.log(
        `Retenção LGPD: ${pendentes} cadastros pendentes apagados, ${anonimizadas} contas anonimizadas`,
      );
    } catch (error) {
      this.logger.error(`Retenção LGPD falhou: ${erroParaLog(error)}`);
    }
    return true;
  }

  async apagarCadastrosPendentes(agora = new Date()): Promise<number> {
    const limite = new Date(
      agora.getTime() - DIAS_CADASTRO_PENDENTE * 86400000,
    );
    const resultado: { affectedRows?: number } = await this.dataSource.query(
      'DELETE FROM pending_registration WHERE expires_at < ?',
      [limite],
    );
    return resultado.affectedRows ?? 0;
  }

  /** Alunos cuja última atividade (ou criação, se nunca acessou) passou do prazo. */
  async anonimizarContasInativas(agora = new Date()): Promise<number> {
    const dias = this.diasDeInatividade();
    if (!dias) return 0;
    const limite = new Date(agora.getTime() - dias * 86400000);
    const candidatos: { id: number }[] = await this.dataSource.query(
      `SELECT id FROM usuario
       WHERE role = 'user' AND anonimizado_em IS NULL
         AND COALESCE(last_seen_at, last_login_at, criado_em) < ?
       ORDER BY id LIMIT ?`,
      [limite, LOTE],
    );
    let total = 0;
    for (const { id } of candidatos) {
      await this.dataSource.transaction(async (manager) => {
        const alvo = await manager.findOne(Usuario, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!alvo || alvo.anonimizado_em) return;
        await this.lgpd.aplicarAnonimizacao(manager, alvo);
        total += 1;
      });
      this.eventEmitter.emit(ACCOUNT_CHANGED_EVENT, { userId: id });
    }
    return total;
  }
}
