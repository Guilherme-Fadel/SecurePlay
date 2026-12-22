import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThan,
} from 'typeorm';
import { Role } from '../../auth/roles.enum';
import { ArcadeGame } from '../../arcade/entities/arcade-game.entity';
import { erroParaLog } from '../../common/utils/erro-log';
import { NotificationService } from '../../notification/notification.service';
import { NotificationScheduler } from '../../notification/notification-scheduler';
import { Usuario } from '../../usuario/usuario.entity';
import { Turma } from '../entities/turma.entity';
import { TurmaAluno } from '../entities/turma-aluno.entity';
import { TurmaProfessor } from '../entities/turma-professor.entity';
import { alunosAtivos } from '../tarefas/tarefas-progresso';
import { TurmaDesafio } from './turma-desafio.entity';
import { progressoAoVivo } from './desafios-progresso';
import { momentoDaConclusao, proximoStatus } from './desafios-regras';

/** Evento emitido pelo arcade depois que a partida concluída foi gravada. */
export const EVENTO_PARTIDA_CONCLUIDA = 'arcade.partida-concluida';
export interface PartidaConcluida {
  usuarioId: number;
  slug: string;
}

const DIA_MS = 24 * 60 * 60 * 1000;
const LOTE = 200;
/** Aviso atrasado (agendador parado) só sai se o fato aconteceu há pouco. */
const JANELA_AVISO_MS = 2 * DIA_MS;

/**
 * Fechamento do desafio da semana e avisos no sino.
 *
 * Conclusão: avaliada ao terminar cada partida do jogo (evento do arcade) e,
 * como rede de segurança, pelo agendador de hora em hora, que também fecha
 * como "não batido" o que passou do domingo. A transição acontece numa
 * transação com a linha do desafio travada (`pessimistic_write`) e só sai de
 * `em_andamento`: avaliações simultâneas resultam em uma única conclusão. O
 * sino vai depois do commit, com chave `once` (sem aviso repetido); falha no
 * envio é refeita pelo agendador via `aviso_conclusao_em`.
 */
@Injectable()
export class DesafiosAvaliacaoService implements OnModuleInit {
  private readonly logger = new Logger(DesafiosAvaliacaoService.name);

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly notificacoes: NotificationService,
    @Optional() private readonly agendador?: NotificationScheduler,
  ) {}

  onModuleInit(): void {
    this.agendador?.registrar({
      nome: 'desafio-semana',
      executar: async () => {
        await this.avisarInicio();
        await this.fecharPendentes();
        await this.avisarConclusoes();
      },
    });
  }

  /** Partida concluída: reavalia o desafio vigente da turma do aluno, se for do mesmo jogo. */
  @OnEvent(EVENTO_PARTIDA_CONCLUIDA, { async: true })
  async aoConcluirPartida(evento: PartidaConcluida): Promise<void> {
    try {
      const agora = new Date();
      const manager = this.dataSource.manager;
      const vinculo = await manager
        .getRepository(TurmaAluno)
        .findOne({ where: { usuario_id: evento.usuarioId } });
      if (!vinculo) return;
      const desafio = await manager.getRepository(TurmaDesafio).findOne({
        where: {
          turma_id: vinculo.turma_id,
          game_key: evento.slug,
          status: 'em_andamento',
          comeca_em: LessThanOrEqual(agora),
          termina_em: MoreThan(agora),
        },
      });
      if (desafio) await this.avaliar(desafio.id, agora);
    } catch (error) {
      this.logger.warn(
        `Falha ao avaliar desafio após partida: ${erroParaLog(error)}`,
      );
    }
  }

  /**
   * Avalia um desafio e, se mudou, grava o resultado. Devolve o status novo
   * (ou `null` quando nada mudou). Idempotente e seguro sob concorrência.
   */
  async avaliar(
    desafioId: number,
    agora: Date = new Date(),
  ): Promise<'concluido' | 'nao_batido' | null> {
    // Leitura sem trava primeiro: a maioria das partidas não fecha o desafio.
    const previa = await this.dataSource
      .getRepository(TurmaDesafio)
      .findOne({ where: { id: desafioId } });
    if (!previa || previa.status !== 'em_andamento') return null;
    const turmaPrevia = await this.turma(this.dataSource.manager, previa);
    if (!turmaPrevia) return null;
    const progressoPrevio = await progressoAoVivo(
      this.dataSource.manager,
      previa,
      turmaPrevia.empresa_id,
    );
    if (!proximoStatus(previa, progressoPrevio.total, agora)) return null;

    const novo = await this.dataSource.transaction(async (manager) => {
      const desafio = await manager.getRepository(TurmaDesafio).findOne({
        where: { id: desafioId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!desafio) return null;
      const turma = await this.turma(manager, desafio);
      if (!turma) return null;
      const { total } = await progressoAoVivo(
        manager,
        desafio,
        turma.empresa_id,
      );
      const status = proximoStatus(desafio, total, agora);
      if (!status) return null;
      desafio.status = status;
      desafio.total_final = total;
      desafio.concluido_em =
        status === 'concluido'
          ? momentoDaConclusao(desafio.termina_em, agora)
          : null;
      await manager.getRepository(TurmaDesafio).save(desafio);
      return status;
    });
    if (novo === 'concluido') await this.avisarConclusoes([desafioId], agora);
    return novo;
  }

  /** Em andamento já começados: conclui quem bateu e fecha quem passou do fim. */
  async fecharPendentes(agora: Date = new Date()): Promise<number> {
    let fechados = 0;
    const desafios = await this.dataSource.getRepository(TurmaDesafio).find({
      select: { id: true },
      where: { status: 'em_andamento', comeca_em: LessThanOrEqual(agora) },
      order: { termina_em: 'ASC', id: 'ASC' },
      take: LOTE,
    });
    for (const { id } of desafios) {
      try {
        if (await this.avaliar(id, agora)) fechados += 1;
      } catch (error) {
        this.logger.warn(
          `Falha ao fechar desafio ${id}: ${erroParaLog(error)}`,
        );
      }
    }
    return fechados;
  }

  /** "Desafio da semana começou": alunos ativos, na criação ou na segunda. */
  async avisarInicio(
    ids?: number[],
    agora: Date = new Date(),
  ): Promise<number> {
    let enviados = 0;
    try {
      const desafios = await this.dataSource.getRepository(TurmaDesafio).find({
        where: {
          ...(ids ? { id: In(ids) } : {}),
          status: 'em_andamento',
          aviso_inicio_em: IsNull(),
          comeca_em: LessThanOrEqual(agora),
          termina_em: MoreThan(agora),
        },
        order: { id: 'ASC' },
        take: LOTE,
      });
      for (const desafio of desafios) {
        try {
          if (desafio.comeca_em.getTime() >= agora.getTime() - JANELA_AVISO_MS)
            enviados += await this.enviarInicio(desafio);
          await this.dataSource
            .getRepository(TurmaDesafio)
            .update(
              { id: desafio.id, aviso_inicio_em: IsNull() },
              { aviso_inicio_em: agora },
            );
        } catch (error) {
          this.logger.warn(
            `Falha ao avisar início do desafio ${desafio.id}: ${erroParaLog(error)}`,
          );
        }
      }
    } catch (error) {
      this.logger.warn(`Falha ao buscar desafios novos: ${erroParaLog(error)}`);
    }
    return enviados;
  }

  /** "A turma bateu o desafio da semana!": alunos ativos e professores da turma. */
  async avisarConclusoes(
    ids?: number[],
    agora: Date = new Date(),
  ): Promise<number> {
    let enviados = 0;
    try {
      const desafios = await this.dataSource.getRepository(TurmaDesafio).find({
        where: {
          ...(ids ? { id: In(ids) } : {}),
          status: 'concluido',
          aviso_conclusao_em: IsNull(),
        },
        order: { id: 'ASC' },
        take: LOTE,
      });
      for (const desafio of desafios) {
        try {
          const recente =
            !!desafio.concluido_em &&
            desafio.concluido_em.getTime() >= agora.getTime() - JANELA_AVISO_MS;
          if (recente) enviados += await this.enviarConclusao(desafio);
          await this.dataSource
            .getRepository(TurmaDesafio)
            .update(
              { id: desafio.id, aviso_conclusao_em: IsNull() },
              { aviso_conclusao_em: agora },
            );
        } catch (error) {
          this.logger.warn(
            `Falha ao avisar conclusão do desafio ${desafio.id}: ${erroParaLog(error)}`,
          );
        }
      }
    } catch (error) {
      this.logger.warn(
        `Falha ao buscar desafios concluídos: ${erroParaLog(error)}`,
      );
    }
    return enviados;
  }

  private async enviarInicio(desafio: TurmaDesafio): Promise<number> {
    const turma = await this.turma(this.dataSource.manager, desafio);
    if (!turma?.ativa) return 0;
    const alunos = await alunosAtivos(
      this.dataSource.manager,
      turma.id,
      turma.empresa_id,
    );
    if (!alunos.length) return 0;
    const jogo = await this.nomeDoJogo(desafio.game_key);
    return this.notificacoes.notify(
      alunos.map((aluno) => ({
        usuarioId: aluno.id,
        type: 'turma' as const,
        title: 'Desafio da semana começou!',
        message: `Jogo: ${jogo}. Meta da turma: ${desafio.meta} partidas até domingo. Cada partida sua ajuda!`,
        link: '/inicio',
        groupKey: `desafio-inicio:${desafio.id}`,
        mode: 'once' as const,
      })),
    );
  }

  private async enviarConclusao(desafio: TurmaDesafio): Promise<number> {
    const manager = this.dataSource.manager;
    const turma = await this.turma(manager, desafio);
    if (!turma?.ativa) return 0;
    const [alunos, professores] = await Promise.all([
      alunosAtivos(manager, turma.id, turma.empresa_id),
      professoresAtivos(manager, turma),
    ]);
    const jogo = await this.nomeDoJogo(desafio.game_key);
    const aviso = (usuarioId: number, link: string) => ({
      usuarioId,
      type: 'turma' as const,
      title: 'A turma bateu o desafio da semana!',
      message: `${desafio.meta} partidas de ${jogo}. A medalha da turma está garantida!`,
      link,
      groupKey: `desafio-concluido:${desafio.id}`,
      mode: 'once' as const,
    });
    const itens = [
      ...alunos.map((aluno) => aviso(aluno.id, '/inicio')),
      ...professores.map((id) =>
        aviso(id, `/admin/turmas/${turma.id}/desafio`),
      ),
    ];
    return itens.length ? this.notificacoes.notify(itens) : 0;
  }

  private turma(manager: EntityManager, desafio: TurmaDesafio) {
    return manager
      .getRepository(Turma)
      .findOne({ where: { id: desafio.turma_id } });
  }

  private async nomeDoJogo(slug: string): Promise<string> {
    const jogo = await this.dataSource
      .getRepository(ArcadeGame)
      .findOne({ select: { title: true }, where: { slug } });
    return jogo?.title ?? 'Jogo';
  }
}

/** Professores vinculados, com conta ativa e da mesma escola da turma. */
export async function professoresAtivos(
  manager: EntityManager,
  turma: Turma,
): Promise<number[]> {
  const linhas = await manager
    .getRepository(Usuario)
    .createQueryBuilder('u')
    .select('u.id', 'id')
    .innerJoin(
      TurmaProfessor,
      'tp',
      'tp.usuario_id = u.id AND tp.turma_id = :turmaId',
      { turmaId: turma.id },
    )
    .where('u.role = :role', { role: Role.TEACHER })
    .andWhere('u.active = 1')
    .andWhere('u.empresa_id = :empresaId', { empresaId: turma.empresa_id })
    .getRawMany<{ id: number | string }>();
  return linhas.map((linha) => Number(linha.id));
}
