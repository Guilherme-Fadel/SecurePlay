import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  And,
  DataSource,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThan,
  Raw,
} from 'typeorm';
import { Aula } from '../../conteudo/aula/aula.entity';
import { ArcadeGame } from '../../arcade/entities/arcade-game.entity';
import { NotificationService } from '../../notification/notification.service';
import { NotificationScheduler } from '../../notification/notification-scheduler';
import { erroParaLog } from '../../common/utils/erro-log';
import { Turma } from '../entities/turma.entity';
import { TurmaTarefa } from './turma-tarefa.entity';
import { alunosAtivos, conclusoes } from './tarefas-progresso';
import { formatarPrazo, precisaLembrete, quandoVence } from './tarefas-regras';

const DIA_MS = 24 * 60 * 60 * 1000;
const LOTE = 200;
/** Aviso de início atrasado (agendador parado) só sai se a tarefa começou há pouco. */
const JANELA_AVISO_INICIO_MS = 2 * DIA_MS;

/**
 * Sino dos alunos para as tarefas: "tarefa nova" quando a tarefa começa (na
 * criação ou pelo agendador, se ela começa depois) e "vence amanhã" ~24 h antes
 * do prazo só para quem ainda não fez. Chaves `once` evitam aviso repetido.
 */
@Injectable()
export class TarefasAvisosService implements OnModuleInit {
  private readonly logger = new Logger(TarefasAvisosService.name);

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly notificacoes: NotificationService,
    @Optional() private readonly agendador?: NotificationScheduler,
  ) {}

  onModuleInit(): void {
    this.agendador?.registrar({
      nome: 'tarefas-prazo',
      executar: async () => {
        await this.avisarInicio();
        await this.lembrarPrazos();
      },
    });
  }

  /** Tarefas abertas que já começaram e ainda não avisaram os alunos (ou só as indicadas). */
  async avisarInicio(
    ids?: number[],
    agora: Date = new Date(),
  ): Promise<number> {
    let enviados = 0;
    try {
      const tarefas = await this.dataSource.getRepository(TurmaTarefa).find({
        where: {
          ...(ids ? { id: In(ids) } : {}),
          status: 'aberta',
          aviso_inicio_em: IsNull(),
          comeca_em: LessThanOrEqual(agora),
          prazo: MoreThan(agora),
        },
        order: { id: 'ASC' },
        take: LOTE,
      });
      for (const tarefa of tarefas) {
        try {
          if (
            tarefa.comeca_em.getTime() >=
            agora.getTime() - JANELA_AVISO_INICIO_MS
          )
            enviados += await this.enviarInicio(tarefa);
          await this.dataSource
            .getRepository(TurmaTarefa)
            .update(
              { id: tarefa.id, aviso_inicio_em: IsNull() },
              { aviso_inicio_em: agora },
            );
        } catch (error) {
          this.logger.warn(
            `Falha ao avisar tarefa ${tarefa.id}: ${erroParaLog(error)}`,
          );
        }
      }
    } catch (error) {
      this.logger.warn(`Falha ao buscar tarefas novas: ${erroParaLog(error)}`);
    }
    return enviados;
  }

  /** Lembrete para prazo nas próximas 24 h, só para quem ainda não fez. */
  async lembrarPrazos(agora: Date = new Date()): Promise<number> {
    let enviados = 0;
    const tarefas = await this.dataSource.getRepository(TurmaTarefa).find({
      where: {
        status: 'aberta',
        comeca_em: LessThanOrEqual(agora),
        prazo: And(
          MoreThan(agora),
          LessThanOrEqual(new Date(agora.getTime() + DIA_MS)),
        ),
        // Já lembradas para o prazo vigente ficam fora do lote: senão, com mais
        // de LOTE tarefas vencendo em 24 h, as mesmas ocupariam o lote para sempre.
        lembrete_prazo: Raw(
          (coluna) => `(${coluna} IS NULL OR ${coluna} <> prazo)`,
        ),
      },
      order: { prazo: 'ASC', id: 'ASC' },
      take: LOTE,
    });
    for (const tarefa of tarefas) {
      try {
        if (!precisaLembrete(tarefa, agora)) {
          // Criada já dentro das 24 h: não lembra, mas marca para sair do lote.
          await this.marcarLembrete(tarefa);
          continue;
        }
        enviados += await this.enviarLembrete(tarefa, agora);
        await this.marcarLembrete(tarefa);
      } catch (error) {
        this.logger.warn(
          `Falha no lembrete da tarefa ${tarefa.id}: ${erroParaLog(error)}`,
        );
      }
    }
    return enviados;
  }

  private async marcarLembrete(tarefa: TurmaTarefa): Promise<void> {
    await this.dataSource
      .getRepository(TurmaTarefa)
      .update(
        { id: tarefa.id, prazo: tarefa.prazo },
        { lembrete_prazo: tarefa.prazo },
      );
  }

  private async enviarInicio(tarefa: TurmaTarefa): Promise<number> {
    const contexto = await this.contexto(tarefa);
    if (!contexto) return 0;
    const alunos = await alunosAtivos(
      this.dataSource.manager,
      contexto.turma.id,
      contexto.turma.empresa_id,
    );
    if (!alunos.length) return 0;
    return this.notificacoes.notify(
      alunos.map((aluno) => ({
        usuarioId: aluno.id,
        type: 'turma' as const,
        title: `Nova tarefa: ${contexto.titulo}`,
        message: `Faça até ${formatarPrazo(tarefa.prazo)}.`,
        link: contexto.link,
        groupKey: `tarefa-nova:${tarefa.id}`,
        mode: 'once' as const,
      })),
    );
  }

  private async enviarLembrete(
    tarefa: TurmaTarefa,
    agora: Date,
  ): Promise<number> {
    const contexto = await this.contexto(tarefa);
    if (!contexto) return 0;
    const manager = this.dataSource.manager;
    const alunos = await alunosAtivos(
      manager,
      contexto.turma.id,
      contexto.turma.empresa_id,
    );
    if (!alunos.length) return 0;
    const feitas =
      (
        await conclusoes(
          manager,
          [tarefa],
          alunos.map((aluno) => aluno.id),
        )
      ).get(tarefa.id) ?? new Map<number, Date>();
    const pendentes = alunos.filter((aluno) => !feitas.has(aluno.id));
    if (!pendentes.length) return 0;
    const quando = quandoVence(tarefa.prazo, agora);
    return this.notificacoes.notify(
      pendentes.map((aluno) => ({
        usuarioId: aluno.id,
        type: 'turma' as const,
        title: `Tarefa vence ${quando}`,
        message: `${contexto.titulo}: faça até ${formatarPrazo(tarefa.prazo)}. Ainda dá tempo!`,
        link: contexto.link,
        groupKey: `tarefa-lembrete:${tarefa.id}:${Math.floor(tarefa.prazo.getTime() / 1000)}`,
        mode: 'once' as const,
      })),
    );
  }

  /** Turma ativa, título exibido e link do sino (aula da tarefa ou a área de jogos). */
  private async contexto(tarefa: TurmaTarefa) {
    const manager = this.dataSource.manager;
    const turma = await manager
      .getRepository(Turma)
      .findOne({ where: { id: tarefa.turma_id } });
    if (!turma || !turma.ativa) return null;
    if (tarefa.tipo === 'aula' && tarefa.aula_id) {
      const aula = await manager
        .getRepository(Aula)
        .findOne({ where: { id: tarefa.aula_id } });
      return {
        turma,
        titulo: tarefa.titulo || aula?.title || 'Aula',
        link: aula ? `/aprender/${aula.modulo_id}/${aula.id}` : '/aprender',
      };
    }
    const jogo = tarefa.game_key
      ? await manager
          .getRepository(ArcadeGame)
          .findOne({ where: { slug: tarefa.game_key } })
      : null;
    return {
      turma,
      titulo: tarefa.titulo || jogo?.title || 'Jogo',
      link: '/jogos',
    };
  }
}
