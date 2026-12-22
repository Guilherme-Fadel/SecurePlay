import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { RedisService } from '../redis/redis.service';
import { getLocalDateKey } from '../common/utils/date.utils';

/**
 * Orçamento diário GLOBAL de e-mails (todos os tipos somados), contado no Redis
 * por dia do calendário de Brasília, para a soma dos limites por tipo nunca
 * passar da cota diária do plano gratuito do provedor (100/dia).
 *
 * - `transacional` (confirmação de e-mail, senha, convites, MFA, confirmação de
 *   responsável): usa o orçamento até EMAIL_TOTAL_DAILY_LIMIT (padrão 95).
 * - `resumo` (resumo dos responsáveis, resumo semanal dos professores, relatório
 *   mensal da direção): só até o total menos EMAIL_RESERVA_TRANSACIONAL
 *   (padrão 30). A reserva fica sempre livre para os transacionais; o resumo que
 *   não cabe sai nas rodadas seguintes.
 *
 * Sem Redis: transacional segue (os limites por tipo continuam valendo) e resumo
 * não sai (fail-closed), como a cota dos responsáveis.
 */
export type CategoriaEmail = 'transacional' | 'resumo';

export const DEFAULT_EMAIL_TOTAL_DAILY_LIMIT = 95;
export const DEFAULT_EMAIL_RESERVA_TRANSACIONAL = 30;
export const TTL_ORCAMENTO_SEGUNDOS = 2 * 24 * 60 * 60;

export function limiteTotalDiario(
  bruto: string | undefined = process.env.EMAIL_TOTAL_DAILY_LIMIT,
): number {
  const valor = Number(bruto?.trim());
  return Number.isSafeInteger(valor) && valor > 0
    ? valor
    : DEFAULT_EMAIL_TOTAL_DAILY_LIMIT;
}

/** Zero é aceito (sem reserva); vazio ou inválido volta ao padrão. */
export function reservaTransacional(
  bruto: string | undefined = process.env.EMAIL_RESERVA_TRANSACIONAL,
): number {
  if (!bruto?.trim()) return DEFAULT_EMAIL_RESERVA_TRANSACIONAL;
  const valor = Number(bruto.trim());
  return Number.isSafeInteger(valor) && valor >= 0
    ? valor
    : DEFAULT_EMAIL_RESERVA_TRANSACIONAL;
}

/** Até quantos e-mails do dia (todos os tipos somados) a categoria ainda pode enviar. */
export function tetoDaCategoria(
  categoria: CategoriaEmail,
  total: number = limiteTotalDiario(),
  reserva: number = reservaTransacional(),
): number {
  return categoria === 'transacional' ? total : Math.max(0, total - reserva);
}

export function chaveDoOrcamento(dia: string): string {
  return `email:orcamento:total:${dia}`;
}

/**
 * Consome uma unidade só se o total do dia ainda está abaixo do teto da
 * categoria (atômico: leitura, comparação e incremento no mesmo script).
 * Devolve o total depois do consumo, ou -1 quando não coube.
 */
export const SCRIPT_CONSUMIR_ORCAMENTO =
  "local usados = tonumber(redis.call('GET', KEYS[1]) or '0'); " +
  'if usados >= tonumber(ARGV[1]) then return -1 end; ' +
  "local valor = redis.call('INCR', KEYS[1]); " +
  "if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end; " +
  'return valor';

/** Orçamento do dia esgotado para a categoria: quem envia resumo adia para a próxima rodada. */
export class OrcamentoEmailEsgotado extends ServiceUnavailableException {
  constructor(readonly categoria: CategoriaEmail) {
    super('Envio de e-mail indisponível');
  }
}

/** Contador do orçamento global sobre o Redis; usado pelo ponto único de envio (EmailService). */
export class OrcamentoEmailGlobal {
  constructor(
    private readonly redis: RedisService | undefined,
    private readonly logger: Logger,
  ) {}

  /** Leitura sem consumo. Sem Redis, resumo responde `false` (fail-closed). */
  async disponivel(
    categoria: CategoriaEmail,
    agora: Date = new Date(),
  ): Promise<boolean> {
    if (!this.redis) return categoria === 'transacional';
    try {
      const usados = Number(
        (await this.redis.get(chaveDoOrcamento(getLocalDateKey(agora)))) ?? 0,
      );
      return usados < tetoDaCategoria(categoria);
    } catch {
      return categoria === 'transacional';
    }
  }

  /** Consome uma unidade; `false` quando a categoria não cabe mais hoje. */
  async consumir(categoria: CategoriaEmail): Promise<boolean> {
    if (!this.redis) {
      if (categoria === 'resumo')
        this.logger.warn(
          'Orçamento global de e-mails sem Redis; resumo adiado.',
        );
      return categoria === 'transacional';
    }
    try {
      const resultado = await this.redis.eval(
        SCRIPT_CONSUMIR_ORCAMENTO,
        [chaveDoOrcamento(getLocalDateKey())],
        [tetoDaCategoria(categoria), TTL_ORCAMENTO_SEGUNDOS],
      );
      return Number(resultado) >= 0;
    } catch {
      // Transacional segue com os limites por tipo; resumo espera o Redis voltar.
      this.logger.warn(
        `Orçamento global de e-mails indisponível (Redis); ${categoria === 'resumo' ? 'resumo adiado' : 'envio transacional mantido'}.`,
      );
      return categoria === 'transacional';
    }
  }
}
