import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { DataSource, EntityManager, LessThanOrEqual, MoreThan } from 'typeorm';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { Turma } from '../entities/turma.entity';
import { Ator, TurmaAcessoService } from '../turma-acesso.service';
import { Paginado, normalizarPaginacao } from '../turma-consultas';
import { TurmaTarefa } from './turma-tarefa.entity';
import {
  StatusNaTurma,
  contar,
  lerData,
  segundos,
  statusNaTurma,
  textoOpcional,
  validarDatasNovas,
  validarPrazo,
} from './tarefas-regras';
import { alunosAtivos, conclusoes } from './tarefas-progresso';
import {
  OpcoesDeTarefa,
  TarefaResumo,
  carregarAlvos,
  carregarTarefa,
  dataDeConclusao,
  montarResumo,
  opcoesDaTurma,
  resumir,
} from './tarefas-leitura';
import {
  assertLimiteDeAbertas,
  validarAula,
  validarJogo,
} from './tarefas-validacao';
import {
  CriarTarefaDto,
  EditarTarefaDto,
  ListarTarefasDto,
} from './tarefas.dto';
import { TarefasAvisosService } from './tarefas-avisos.service';
import { ordenacaoDaGrid } from '../../common/utils/ordenacao-grid';

export type { OpcoesDeTarefa, TarefaResumo } from './tarefas-leitura';

export interface AlunoNaTarefa {
  id: number;
  name: string;
  nickname: string | null;
  status: StatusNaTurma;
  feita_em: string | null;
}

type Escrita = (
  manager: EntityManager,
  turma: Turma,
  ator: Ator,
) => Promise<TurmaTarefa>;

/** Tarefas com prazo da turma: professor vinculado, admin da escola e plataforma. */
@Injectable()
export class TarefasService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly audit: AdminAuditService,
    private readonly avisos: TarefasAvisosService,
  ) {}

  /** Aulas da jornada da turma (com estado de abertura) e jogos liberados para a escola. */
  async opcoes(atorId: number, turmaId: number): Promise<OpcoesDeTarefa> {
    const turma = await this.turmaVisivel(atorId, turmaId);
    return opcoesDaTurma(this.dataSource.manager, turma, new Date());
  }

  /** Em andamento (prazo futuro, mais próximo primeiro), encerradas ou canceladas. */
  async listar(
    atorId: number,
    turmaId: number,
    filtros: ListarTarefasDto,
  ): Promise<Paginado<TarefaResumo>> {
    const turma = await this.turmaVisivel(atorId, turmaId);
    const { page, pageSize } = normalizarPaginacao(filtros);
    const agora = segundos(new Date());
    const situacao = filtros.situacao ?? 'em_andamento';
    const emAndamento = situacao === 'em_andamento';
    const where =
      situacao === 'canceladas'
        ? { turma_id: turma.id, status: 'cancelada' as const }
        : {
            turma_id: turma.id,
            status: 'aberta' as const,
            prazo: emAndamento ? MoreThan(agora) : LessThanOrEqual(agora),
          };
    const pedida = ordenacaoDaGrid(filtros, {
      tarefa: 'titulo',
      prazo: 'prazo',
    });
    const [tarefas, total] = await this.dataSource
      .getRepository(TurmaTarefa)
      .findAndCount({
        where,
        order: pedida
          ? { [pedida.expressoes[0]]: pedida.direcao, id: pedida.direcao }
          : emAndamento
            ? { prazo: 'ASC', id: 'ASC' }
            : { prazo: 'DESC', id: 'DESC' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
    return {
      items: await resumir(this.dataSource.manager, turma, tarefas, agora),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async criar(
    atorId: number,
    turmaId: number,
    dto: CriarTarefaDto,
  ): Promise<TarefaResumo> {
    const agora = new Date();
    const datas = validarDatasNovas(
      lerData(dto.comeca_em, 'Data de início'),
      lerData(dto.prazo, 'Prazo')!,
      agora,
    );
    const resumo = await this.escrever(
      atorId,
      turmaId,
      true,
      async (manager, turma, ator) => {
        const alvo =
          dto.tipo === 'aula'
            ? await validarAula(manager, turma, dto.aula_id, datas.comecaEm)
            : await validarJogo(manager, turma, dto.game_key);
        await assertLimiteDeAbertas(manager, turma.id, agora);
        const repositorio = manager.getRepository(TurmaTarefa);
        const tarefa = await repositorio.save(
          repositorio.create({
            turma_id: turma.id,
            criada_por: ator.id,
            tipo: dto.tipo,
            ...alvo,
            titulo: textoOpcional(dto.titulo),
            instrucao: textoOpcional(dto.instrucao),
            comeca_em: datas.comecaEm,
            prazo: datas.prazo,
            status: 'aberta',
            aviso_inicio_em: null,
            lembrete_prazo: null,
          }),
        );
        await this.registrar(manager, ator.id, turma, 'turma.tarefa_criada', {
          tarefa_id: tarefa.id,
          tipo: tarefa.tipo,
          aula_id: tarefa.aula_id,
          game_key: tarefa.game_key,
          prazo: tarefa.prazo.toISOString(),
        });
        return tarefa;
      },
    );
    // Sino só depois do commit; falha aqui não desfaz a tarefa (o agendador tenta de novo).
    if (resumo.situacao === 'em_andamento')
      await this.avisos.avisarInicio([resumo.id]);
    return resumo;
  }

  /** Só prazo e instrução; título, alvo e início ficam como criados. */
  async editar(
    atorId: number,
    turmaId: number,
    tarefaId: number,
    dto: EditarTarefaDto,
  ): Promise<TarefaResumo> {
    if (dto.prazo === undefined && dto.instrucao === undefined)
      throw new BadRequestException('Nada para alterar');
    const agora = new Date();
    const novoPrazo = lerData(dto.prazo, 'Prazo');
    return this.escrever(
      atorId,
      turmaId,
      true,
      async (manager, turma, ator) => {
        const tarefa = await carregarTarefa(manager, turma.id, tarefaId);
        if (tarefa.status !== 'aberta')
          throw new ConflictException('Tarefa cancelada');
        const mudancas: Record<string, unknown> = {};
        if (novoPrazo) {
          validarPrazo(tarefa.comeca_em, novoPrazo, agora);
          // Reabrir tarefa já vencida volta a contar no limite de abertas.
          if (tarefa.prazo.getTime() <= agora.getTime())
            await assertLimiteDeAbertas(manager, turma.id, agora);
          mudancas.prazo_anterior = tarefa.prazo.toISOString();
          mudancas.prazo = novoPrazo.toISOString();
          tarefa.prazo = novoPrazo;
        }
        if (dto.instrucao !== undefined) {
          tarefa.instrucao = textoOpcional(dto.instrucao);
          mudancas.instrucao_tamanho = tarefa.instrucao?.length ?? 0;
        }
        await manager.getRepository(TurmaTarefa).save(tarefa);
        await this.registrar(manager, ator.id, turma, 'turma.tarefa_alterada', {
          tarefa_id: tarefa.id,
          ...mudancas,
        });
        return tarefa;
      },
    );
  }

  /** Cancelamento lógico: some para os alunos e fica no histórico (também em turma arquivada). */
  async cancelar(
    atorId: number,
    turmaId: number,
    tarefaId: number,
  ): Promise<TarefaResumo> {
    return this.escrever(
      atorId,
      turmaId,
      false,
      async (manager, turma, ator) => {
        const tarefa = await carregarTarefa(manager, turma.id, tarefaId);
        if (tarefa.status === 'cancelada')
          throw new ConflictException('Tarefa já cancelada');
        tarefa.status = 'cancelada';
        await manager.getRepository(TurmaTarefa).save(tarefa);
        await this.registrar(
          manager,
          ator.id,
          turma,
          'turma.tarefa_cancelada',
          { tarefa_id: tarefa.id },
        );
        return tarefa;
      },
    );
  }

  /** Quem fez no prazo, com atraso ou ainda não fez; gestão vê o nome real (S10). */
  async acompanhamento(
    atorId: number,
    turmaId: number,
    tarefaId: number,
  ): Promise<{ tarefa: TarefaResumo; alunos: AlunoNaTarefa[] }> {
    const turma = await this.turmaVisivel(atorId, turmaId);
    const manager = this.dataSource.manager;
    const tarefa = await carregarTarefa(manager, turma.id, tarefaId);
    const alunos = await alunosAtivos(manager, turma.id, turma.empresa_id);
    const ids = alunos.map((aluno) => aluno.id);
    const [porTarefa, alvos] = await Promise.all([
      conclusoes(manager, [tarefa], ids),
      carregarAlvos(manager, [tarefa]),
    ]);
    const feitas = porTarefa.get(tarefa.id) ?? new Map<number, Date>();
    return {
      tarefa: montarResumo(
        tarefa,
        alvos,
        contar(ids, feitas, tarefa.prazo),
        segundos(new Date()),
      ),
      alunos: alunos.map((aluno) => {
        const feitaEm = feitas.get(aluno.id) ?? null;
        return {
          id: aluno.id,
          name: aluno.name,
          nickname: aluno.nickname,
          status: statusNaTurma(feitaEm, tarefa.prazo),
          feita_em: dataDeConclusao(feitaEm),
        };
      }),
    };
  }

  /** Leitura: inclui o suporte da plataforma (só leitura). */
  private async turmaVisivel(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    return this.acesso.assertPodeVerTurma(ator, turmaId);
  }

  private async turmaAutorizada(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    return this.acesso.assertPodeEditarJornada(ator, turmaId);
  }

  /**
   * Escrita com a linha da turma travada (pessimistic_write): duas criações
   * simultâneas não passam juntas do limite de abertas.
   */
  private async escrever(
    atorId: number,
    turmaId: number,
    exigeTurmaAtiva: boolean,
    trabalho: Escrita,
  ): Promise<TarefaResumo> {
    const ator = await this.acesso.carregarAtor(atorId);
    const { turma, tarefa } = await this.dataSource.transaction(
      async (manager) => {
        const turma = await this.acesso.assertPodeEditarJornada(ator, turmaId, {
          manager,
          lock: true,
        });
        if (exigeTurmaAtiva && !turma.ativa)
          throw new ConflictException('Turma arquivada');
        return { turma, tarefa: await trabalho(manager, turma, ator) };
      },
    );
    const [resumo] = await resumir(
      this.dataSource.manager,
      turma,
      [tarefa],
      segundos(new Date()),
    );
    return resumo;
  }

  private registrar(
    manager: EntityManager,
    atorId: number,
    turma: Turma,
    acao: string,
    detalhes: Record<string, unknown>,
  ) {
    return this.audit.registrar(
      {
        empresaId: turma.empresa_id,
        atorId,
        acao,
        alvoTipo: 'turma',
        alvoId: turma.id,
        detalhes,
      },
      manager,
    );
  }
}
