import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { EmailService, ComposedEmail } from '../registration/email.service';
import { OrcamentoEmailEsgotado } from '../registration/email-orcamento';
import { RedisService } from '../redis/redis.service';
import { NotificationScheduler } from '../notification/notification-scheduler';
import { erroParaLog } from '../common/utils/erro-log';
import { RelatorioInstituicaoService } from '../admin/relatorios/instituicao/relatorio-instituicao.service';
import { primeiroNome } from '../responsaveis/responsaveis-regras';
import type { TipoRelatorioEmail } from './relatorio-email-preferencia.entity';
import { RelatoriosEmailPreferenciasService } from './relatorios-email-preferencias.service';
import {
  contarPendentes,
  destinatariosPendentes,
  resumoSemanalDaTurma,
  turmasDoProfessor,
  type Destinatario,
  type ResumoSemanalTurma,
} from './relatorios-email-dados';
import {
  emailMensalEscola,
  emailSemanalProfessor,
} from './relatorios-email-conteudo';
import { mesDoRelatorio, semanaDoRelatorio } from './relatorios-email-regras';

export type ResultadoRelatorio = 'enviada' | 'sem_cota' | 'falhou' | 'ignorada';

export interface BalancoRelatorio {
  tipo: TipoRelatorioEmail;
  periodo: string | null;
  enviados: number;
  adiados: number;
  falhas: number;
  ignorados: number;
}

const LOTE = 50;
const CHAVE_TRAVA = 'lock:relatorios-email';
const TTL_TRAVA_MS = 50 * 60 * 1000;
/** Depois de tantas falhas no mesmo período, o destinatário fica para o próximo ciclo. */
export const MAX_TENTATIVAS = 3;
const TTL_TENTATIVAS_SEGUNDOS = 35 * 24 * 60 * 60;

/**
 * Job `relatorios-email` do agendador de notificações (R7): resumo semanal das
 * turmas para cada professor (segunda 08:00, Brasília) e relatório mensal da
 * escola para cada administrador (dia 1, 08:00). Idempotente por período e
 * pessoa (marca condicional antes do envio, desfeita na falha); os e-mails são
 * da categoria `resumo` do orçamento global, então o que não cabe sai nas
 * rodadas seguintes. Logs só com contagens e ids, nunca e-mail ou nome.
 */
@Injectable()
export class RelatoriosEmailService implements OnModuleInit {
  private readonly logger = new Logger(RelatoriosEmailService.name);

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly email: EmailService,
    private readonly preferencias: RelatoriosEmailPreferenciasService,
    private readonly instituicao: RelatorioInstituicaoService,
    private readonly redis: RedisService,
    @Optional() private readonly agendador?: NotificationScheduler,
  ) {}

  onModuleInit(): void {
    this.agendador?.registrar({
      nome: 'relatorios-email',
      executar: async () => {
        await this.rodada();
      },
    });
  }

  /** Uma rodada (de hora em hora), com trava própria no Redis; sem Redis, nada sai. */
  async rodada(agora: Date = new Date()): Promise<BalancoRelatorio[]> {
    const dono = randomUUID();
    try {
      if (!(await this.redis.acquireLease(CHAVE_TRAVA, dono, TTL_TRAVA_MS)))
        return [];
    } catch {
      this.logger.warn('Relatórios por e-mail: trava indisponível (Redis).');
      return [];
    }
    try {
      return [
        await this.enviarPeriodo(
          'semanal_professor',
          semanaDoRelatorio(agora),
          agora,
        ),
        await this.enviarPeriodo('mensal_escola', mesDoRelatorio(agora), agora),
      ];
    } finally {
      await this.redis.releaseLease(CHAVE_TRAVA, dono).catch(() => undefined);
    }
  }

  async enviarPeriodo(
    tipo: TipoRelatorioEmail,
    periodo: string | null,
    agora: Date,
  ): Promise<BalancoRelatorio> {
    const balanco: BalancoRelatorio = {
      tipo,
      periodo,
      enviados: 0,
      adiados: 0,
      falhas: 0,
      ignorados: 0,
    };
    if (!periodo) return balanco;
    let ultimoId = 0;
    let semCota = false;
    try {
      while (!semCota) {
        const lote = await destinatariosPendentes(
          this.dataSource,
          tipo,
          periodo,
          agora,
          ultimoId,
          LOTE,
        );
        if (!lote.length) break;
        for (const destinatario of lote) {
          ultimoId = destinatario.id;
          const resultado = await this.enviarUm(
            tipo,
            destinatario,
            periodo,
            agora,
          );
          if (resultado === 'sem_cota') {
            semCota = true;
            break;
          }
          if (resultado === 'enviada') balanco.enviados++;
          else if (resultado === 'falhou') balanco.falhas++;
          else balanco.ignorados++;
        }
        if (lote.length < LOTE) break;
      }
      if (semCota)
        balanco.adiados = await contarPendentes(
          this.dataSource,
          tipo,
          periodo,
          agora,
        );
    } catch (error) {
      this.logger.warn(
        `Falha nos relatórios por e-mail (${tipo}): ${erroParaLog(error)}`,
      );
    }
    if (balanco.enviados || balanco.adiados || balanco.falhas)
      this.logger.log(
        `Relatórios por e-mail ${tipo} (${periodo}): ${balanco.enviados} enviados, ${balanco.adiados} adiados pelo orçamento diário, ${balanco.falhas} falhas, ${balanco.ignorados} sem envio.`,
      );
    return balanco;
  }

  private async enviarUm(
    tipo: TipoRelatorioEmail,
    destinatario: Destinatario,
    periodo: string,
    agora: Date,
  ): Promise<ResultadoRelatorio> {
    // Sem espaço no orçamento global (ou sem Redis): nem marca, fica para depois.
    if (!(await this.email.orcamentoDisponivel('resumo', agora)))
      return 'sem_cota';
    const linha = await this.preferencias.garantir(destinatario.id, tipo);
    if (!linha.ativo) return 'ignorada';
    if (!(await this.preferencias.reivindicar(linha, periodo, agora)))
      return 'ignorada';
    try {
      await this.preferencias.conferirDescadastro(linha);
      const mensagem = await this.montar(
        tipo,
        destinatario,
        periodo,
        agora,
        this.preferencias.linkDescadastro(linha),
      );
      // Professor sem turma ativa (mudou desde a busca): o período fica marcado, sem e-mail.
      if (!mensagem) return 'ignorada';
      await this.email.sendComposed(
        destinatario.email,
        mensagem,
        `relatorio-${tipo}-${destinatario.id}-${periodo}`,
        this.preferencias.cabecalhosDescadastro(linha),
        'resumo',
      );
      return 'enviada';
    } catch (error) {
      if (error instanceof OrcamentoEmailEsgotado) {
        await this.preferencias.desfazer(linha, periodo).catch(() => undefined);
        return 'sem_cota';
      }
      const desistir = await this.registrarFalha(
        tipo,
        destinatario.id,
        periodo,
      );
      this.logger.warn(
        `Relatório por e-mail não enviado (${tipo}, id ${destinatario.id})${desistir ? '; fica para o próximo ciclo' : ''}: ${erroParaLog(error)}`,
      );
      if (!desistir)
        await this.preferencias.desfazer(linha, periodo).catch(() => undefined);
      return 'falhou';
    }
  }

  /** Conta a falha do período; `true` quando chegou ao limite de tentativas. */
  private async registrarFalha(
    tipo: TipoRelatorioEmail,
    usuarioId: number,
    periodo: string,
  ): Promise<boolean> {
    try {
      const tentativas = await this.redis.incrBy(
        `relatorios-email:falhas:${tipo}:${usuarioId}:${periodo}`,
        1,
        TTL_TENTATIVAS_SEGUNDOS,
      );
      return tentativas >= MAX_TENTATIVAS;
    } catch {
      return false;
    }
  }

  private async montar(
    tipo: TipoRelatorioEmail,
    destinatario: Destinatario,
    periodo: string,
    agora: Date,
    linkDescadastro: string,
  ): Promise<ComposedEmail | null> {
    const nome = primeiroNome(destinatario);
    if (tipo === 'mensal_escola') {
      const relatorio = await this.instituicao.relatorioDoMes(
        destinatario.empresa_id,
        periodo,
      );
      return emailMensalEscola({
        primeiroNome: nome,
        mes: periodo,
        relatorio,
        linkRelatorio: this.email.siteUrl('/admin/relatorios/escola'),
        linkDescadastro,
      });
    }
    const turmas = await turmasDoProfessor(
      this.dataSource,
      destinatario.id,
      destinatario.empresa_id,
    );
    if (!turmas.length) return null;
    const resumos: Array<ResumoSemanalTurma & { link: string }> = [];
    for (const turma of turmas)
      resumos.push({
        ...(await resumoSemanalDaTurma(
          this.dataSource.manager,
          turma,
          destinatario.empresa_id,
          periodo,
          agora,
        )),
        link: this.email.siteUrl(`/admin/turmas/${turma.id}/painel`),
      });
    return emailSemanalProfessor({
      primeiroNome: nome,
      semana: periodo,
      turmas: resumos,
      linkTurmas: this.email.siteUrl('/admin/turmas'),
      linkDescadastro,
    });
  }
}
