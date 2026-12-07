import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { DataSource, In, IsNull, LessThan, MoreThan, Or } from 'typeorm';
import { EmailService } from '../registration/email.service';
import { OrcamentoEmailEsgotado } from '../registration/email-orcamento';
import { NotificationScheduler } from '../notification/notification-scheduler';
import { erroParaLog } from '../common/utils/erro-log';
import { limitesDaSemana } from '../turma/desafios/desafios-regras';
import { ResponsavelAluno } from './responsavel-aluno.entity';
import { ResponsavelRelatorioLink } from './responsavel-relatorio-link.entity';
import {
  expiraRelatorio,
  gerarToken,
  hashToken,
  semanaDoResumo,
} from './responsaveis-regras';
import { carregarAluno, resumoDoPeriodo } from './responsaveis-dados';
import { emailResumo } from './responsaveis-emails';
import {
  ResponsaveisEnvioService,
  ResultadoEnvio,
} from './responsaveis-envio.service';

const LOTE = 100;
const LOTE_LIMPEZA = 1000;

/** Responsáveis confirmados que ainda não receberam o resumo da semana. */
export const ondeResumoPendente = (semana: string) => ({
  status: 'confirmado' as const,
  ultimo_resumo_semana: Or(IsNull(), LessThan(semana)),
});

export interface BalancoResumo {
  semana: string | null;
  enviados: number;
  adiados: number;
  falhas: number;
  ignorados: number;
}

/**
 * Job `responsaveis` do agendador de notificações: limpa links vencidos, manda as
 * confirmações na fila e o resumo semanal (P8). Idempotente por semana; a cota
 * diária é a mesma das confirmações (ResponsaveisEnvioService).
 */
@Injectable()
export class ResponsaveisResumoService implements OnModuleInit {
  private readonly logger = new Logger(ResponsaveisResumoService.name);

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly email: EmailService,
    private readonly envio: ResponsaveisEnvioService,
    @Optional() private readonly agendador?: NotificationScheduler,
  ) {}

  onModuleInit(): void {
    this.agendador?.registrar({
      nome: 'responsaveis',
      executar: async () => {
        await this.rodada();
      },
    });
  }

  /** Uma rodada do agendador (de hora em hora, com trava no Redis). */
  async rodada(agora: Date = new Date()): Promise<void> {
    await this.limparLinksVencidos(agora);
    await this.envio.enviarConfirmacoesNaFila(agora);
    await this.enviarResumos(agora);
  }

  /**
   * Resumo semanal: a partir de segunda 09:00 (Brasília), um e-mail por
   * responsável confirmado com a semana anterior do aluno. A linha é marcada com a
   * semana antes do envio (atualização condicional), então duas rodadas nunca
   * mandam o mesmo resumo; falha no envio desfaz a marca e tenta na próxima rodada.
   */
  async enviarResumos(agora: Date = new Date()): Promise<BalancoResumo> {
    const semana = semanaDoResumo(agora);
    const balanco: BalancoResumo = {
      semana,
      enviados: 0,
      adiados: 0,
      falhas: 0,
      ignorados: 0,
    };
    if (!semana) return balanco;
    const repo = this.dataSource.getRepository(ResponsavelAluno);
    let ultimoId = 0;
    let semCota = false;
    try {
      while (!semCota) {
        const lote = await repo.find({
          where: { ...ondeResumoPendente(semana), id: MoreThan(ultimoId) },
          order: { id: 'ASC' },
          take: LOTE,
        });
        if (!lote.length) break;
        for (const responsavel of lote) {
          ultimoId = responsavel.id;
          const resultado = await this.enviarResumo(responsavel, semana, agora);
          if (resultado === 'sem_cota') {
            semCota = true;
            break;
          }
          if (resultado === 'enviada') balanco.enviados++;
          else if (resultado === 'falhou') balanco.falhas++;
          else balanco.ignorados++;
        }
      }
      if (semCota)
        balanco.adiados = await repo.count({
          where: ondeResumoPendente(semana),
        });
    } catch (error) {
      this.logger.warn(
        `Falha no resumo semanal dos responsáveis: ${erroParaLog(error)}`,
      );
    }
    if (balanco.enviados || balanco.adiados || balanco.falhas)
      this.logger.log(
        `Resumo semanal dos responsáveis (semana ${semana}): ${balanco.enviados} enviados, ${balanco.adiados} adiados pelo limite diário, ${balanco.falhas} falhas, ${balanco.ignorados} sem envio.`,
      );
    return balanco;
  }

  private async enviarResumo(
    responsavel: ResponsavelAluno,
    semana: string,
    agora: Date,
  ): Promise<ResultadoEnvio> {
    const repo = this.dataSource.getRepository(ResponsavelAluno);
    const manager = this.dataSource.manager;
    const marcar = () =>
      repo.update(
        {
          id: responsavel.id,
          status: 'confirmado',
          ultimo_resumo_semana: Or(IsNull(), LessThan(semana)),
        },
        { ultimo_resumo_semana: semana, ultimo_resumo_em: agora },
      );
    const aluno = await carregarAluno(manager, responsavel.aluno_id);
    if (!aluno) {
      // Conta inativa ou anonimizada: a semana fica marcada, sem e-mail.
      await marcar();
      return 'ignorada';
    }
    if (!(await this.envio.reservarCota(agora))) return 'sem_cota';
    if (!(await marcar()).affected) return 'ignorada';

    const desfazer = async (linkId: number | null) => {
      await repo.update(
        { id: responsavel.id, ultimo_resumo_semana: semana },
        {
          ultimo_resumo_semana: responsavel.ultimo_resumo_semana,
          ultimo_resumo_em: responsavel.ultimo_resumo_em,
        },
      );
      if (linkId)
        await this.dataSource
          .getRepository(ResponsavelRelatorioLink)
          .delete({ id: linkId });
    };

    let linkId: number | null = null;
    try {
      const resumo = await resumoDoPeriodo(
        manager,
        aluno,
        { ...limitesDaSemana(semana), semanaDesafio: semana },
        agora,
      );
      const token = gerarToken();
      const link = await this.dataSource
        .getRepository(ResponsavelRelatorioLink)
        .save({
          aluno_id: aluno.id,
          responsavel_id: responsavel.id,
          token_hash: hashToken(token),
          origem: 'resumo' as const,
          criado_por: null,
          expira_em: expiraRelatorio('resumo', agora),
        });
      linkId = link.id;
      await this.envio.conferirDescadastro(responsavel);
      await this.email.sendComposed(
        responsavel.email,
        emailResumo({
          primeiroNome: aluno.primeiro_nome,
          escola: aluno.escola,
          turma: aluno.turma?.nome ?? null,
          semana,
          resumo,
          linkRelatorio: this.email.siteUrl(`/responsavel/relatorio/${token}`),
          linkDescadastro: this.envio.linkDescadastro(responsavel),
        }),
        `responsavel-resumo-${responsavel.id}-${semana}`,
        this.envio.cabecalhosDescadastro(responsavel),
        'resumo',
      );
      return 'enviada';
    } catch (error) {
      if (error instanceof OrcamentoEmailEsgotado) {
        // Orçamento global do dia acabou: a semana volta para a fila sem contar falha.
        await desfazer(linkId).catch(() => undefined);
        return 'sem_cota';
      }
      this.logger.warn(
        `Resumo de responsável não enviado (id ${responsavel.id}): ${erroParaLog(error)}`,
      );
      await desfazer(linkId).catch(() => undefined);
      return 'falhou';
    }
  }

  /** Links do relatório vencidos saem do banco em lotes. */
  async limparLinksVencidos(agora: Date = new Date()): Promise<number> {
    let removidos = 0;
    try {
      const repo = this.dataSource.getRepository(ResponsavelRelatorioLink);
      for (;;) {
        const vencidos = await repo.find({
          select: { id: true },
          where: { expira_em: LessThan(agora) },
          take: LOTE_LIMPEZA,
        });
        if (!vencidos.length) break;
        await repo.delete({ id: In(vencidos.map((v) => v.id)) });
        removidos += vencidos.length;
        if (vencidos.length < LOTE_LIMPEZA) break;
      }
    } catch (error) {
      this.logger.warn(
        `Falha ao limpar links de relatório: ${erroParaLog(error)}`,
      );
    }
    return removidos;
  }
}
