import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DataSource, IsNull } from 'typeorm';
import { EmailService } from '../registration/email.service';
import { OrcamentoEmailEsgotado } from '../registration/email-orcamento';
import { RedisService } from '../redis/redis.service';
import { getLocalDateKey } from '../common/utils/date.utils';
import { erroParaLog } from '../common/utils/erro-log';
import { ResponsavelAluno } from './responsavel-aluno.entity';
import {
  expiraConfirmacao,
  gerarToken,
  hashToken,
  limiteDiarioEmails,
  tokenDescadastro,
} from './responsaveis-regras';
import { carregarAluno } from './responsaveis-dados';
import { emailConfirmacao } from './responsaveis-emails';
import {
  EVENTO_RESPONSAVEIS_CADASTRADOS,
  type ResponsaveisCadastrados,
} from './responsaveis-planilha';

export type ResultadoEnvio = 'enviada' | 'sem_cota' | 'falhou' | 'ignorada';

const LOTE = 100;
const TTL_COTA_SEGUNDOS = 2 * 24 * 60 * 60;

/**
 * Envio dos e-mails aos responsáveis: confirmação (double opt-in) e resumo
 * semanal. Tudo passa pela cota diária EMAIL_RESPONSAVEIS_DAILY_LIMIT (padrão 80,
 * abaixo dos 100/dia do plano gratuito do provedor); o que não cabe fica na fila e
 * sai na próxima rodada do agendador. Logs só com contagens, nunca e-mail ou token.
 */
@Injectable()
export class ResponsaveisEnvioService {
  private readonly logger = new Logger(ResponsaveisEnvioService.name);

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly email: EmailService,
    private readonly redis: RedisService,
  ) {}

  /**
   * Consome uma unidade da cota do dia (horário de Brasília). Sem Redis não envia:
   * a fila espera a próxima rodada em vez de arriscar estourar a cota do provedor.
   */
  async reservarCota(agora: Date = new Date()): Promise<boolean> {
    try {
      const usados = await this.redis.incrBy(
        `responsaveis:email:cota:${getLocalDateKey(agora)}`,
        1,
        TTL_COTA_SEGUNDOS,
      );
      return usados <= limiteDiarioEmails();
    } catch {
      this.logger.warn(
        'Cota de e-mails dos responsáveis indisponível (Redis).',
      );
      return false;
    }
  }

  /** Contador diário por aluno (cadastros, reenvios); sem Redis, a ação espera (503). */
  async contarNoDia(
    tipo: 'cadastro' | 'reenvio',
    alunoId: number,
    limite: number,
    mensagem: string,
  ): Promise<void> {
    let usados: number;
    try {
      usados = await this.redis.incrBy(
        `responsaveis:${tipo}:${alunoId}:${getLocalDateKey()}`,
        1,
        TTL_COTA_SEGUNDOS,
      );
    } catch {
      throw new ServiceUnavailableException(
        'Não foi possível concluir agora. Tente de novo em instantes.',
      );
    }
    if (usados > limite)
      throw new HttpException(mensagem, HttpStatus.TOO_MANY_REQUESTS);
  }

  @OnEvent(EVENTO_RESPONSAVEIS_CADASTRADOS, { async: true })
  async aoCadastrar(evento: ResponsaveisCadastrados): Promise<void> {
    for (const id of evento.ids ?? []) {
      const resultado = await this.enviarConfirmacao(id).catch(
        () => 'falhou' as const,
      );
      // Sem cota, o restante fica na fila do agendador.
      if (resultado === 'sem_cota') return;
    }
  }

  /**
   * Gera um token novo de confirmação (7 dias, uso único, só o hash no banco) e
   * envia. Sem cota ou com falha no envio, a linha volta para a fila.
   */
  async enviarConfirmacao(
    responsavelId: number,
    agora: Date = new Date(),
  ): Promise<ResultadoEnvio> {
    const repo = this.dataSource.getRepository(ResponsavelAluno);
    const atual = await repo.findOne({ where: { id: responsavelId } });
    if (!atual || atual.status !== 'pendente') return 'ignorada';
    const aluno = await carregarAluno(this.dataSource.manager, atual.aluno_id);
    if (!aluno) return 'ignorada';
    if (!(await this.reservarCota(agora))) return 'sem_cota';

    const token = gerarToken();
    const reservado = await this.dataSource.transaction(async (manager) => {
      const linha = await manager.getRepository(ResponsavelAluno).findOne({
        where: { id: responsavelId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!linha || linha.status !== 'pendente') return null;
      await manager.getRepository(ResponsavelAluno).update(linha.id, {
        confirmacao_token_hash: hashToken(token),
        confirmacao_expira_em: expiraConfirmacao(agora),
        confirmacao_enviada_em: agora,
      });
      return linha;
    });
    if (!reservado) return 'ignorada';

    try {
      await this.conferirDescadastro(reservado);
      await this.email.sendComposed(
        reservado.email,
        emailConfirmacao({
          primeiroNome: aluno.primeiro_nome,
          escola: aluno.escola,
          linkConfirmar: this.email.siteUrl('/responsavel/confirmar', token),
          linkDescadastro: this.linkDescadastro(reservado),
        }),
        `responsavel-confirmacao-${hashToken(token)}`,
        this.cabecalhosDescadastro(reservado),
      );
      return 'enviada';
    } catch (error) {
      const semOrcamento = error instanceof OrcamentoEmailEsgotado;
      if (!semOrcamento)
        this.logger.warn(
          `Confirmação de responsável não enviada (id ${responsavelId}): ${erroParaLog(error)}`,
        );
      await repo.update(
        { id: responsavelId, confirmacao_token_hash: hashToken(token) },
        {
          confirmacao_token_hash: null,
          confirmacao_expira_em: null,
          confirmacao_enviada_em: null,
        },
      );
      // Orçamento global do dia esgotado: a confirmação fica na fila do agendador.
      return semOrcamento ? 'sem_cota' : 'falhou';
    }
  }

  /** Confirmações pendentes que ainda não saíram (cadastro sem cota ou falha). */
  async enviarConfirmacoesNaFila(agora: Date = new Date()): Promise<number> {
    let enviadas = 0;
    try {
      const fila = await this.dataSource.getRepository(ResponsavelAluno).find({
        select: { id: true },
        where: { status: 'pendente', confirmacao_enviada_em: IsNull() },
        order: { id: 'ASC' },
        take: LOTE,
      });
      for (const { id } of fila) {
        const resultado = await this.enviarConfirmacao(id, agora);
        if (resultado === 'sem_cota') break;
        if (resultado === 'enviada') enviadas++;
      }
      if (fila.length)
        this.logger.log(
          `Confirmações de responsáveis: ${enviadas} enviadas de ${fila.length} na fila.`,
        );
    } catch (error) {
      this.logger.warn(
        `Falha na fila de confirmações de responsáveis: ${erroParaLog(error)}`,
      );
    }
    return enviadas;
  }

  /**
   * O token de descadastro depende da chave do servidor: se ela mudou, o hash da
   * linha é atualizado antes de mandar um e-mail novo com o link.
   */
  async conferirDescadastro(responsavel: ResponsavelAluno) {
    const hash = hashToken(tokenDescadastro(responsavel.descadastro_chave));
    if (hash === responsavel.descadastro_token_hash) return;
    await this.dataSource
      .getRepository(ResponsavelAluno)
      .update(responsavel.id, { descadastro_token_hash: hash });
    responsavel.descadastro_token_hash = hash;
  }

  linkDescadastro(responsavel: ResponsavelAluno): string {
    return this.email.siteUrl(
      '/responsavel/descadastrar',
      tokenDescadastro(responsavel.descadastro_chave),
    );
  }

  cabecalhosDescadastro(responsavel: ResponsavelAluno): Record<string, string> {
    return { 'List-Unsubscribe': `<${this.linkDescadastro(responsavel)}>` };
  }
}
