import { Inject, Injectable } from '@nestjs/common';
import { DataSource, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { Role } from '../../auth/roles.enum';
import { Turma } from '../entities/turma.entity';
import { TurmaAluno } from '../entities/turma-aluno.entity';
import { TurmaAcessoService } from '../turma-acesso.service';
import { TurmaTarefa } from './turma-tarefa.entity';
import { conclusoes } from './tarefas-progresso';
import {
  Alvos,
  carregarAlvos,
  dataDeConclusao,
  moduloDe,
  tituloDe,
} from './tarefas-leitura';
import {
  DIAS_ATRASADA_VISIVEL,
  StatusDoAluno,
  statusDoAluno,
  statusNaTurma,
  visivelParaAluno,
} from './tarefas-regras';

const DIA_MS = 24 * 60 * 60 * 1000;
const LIMITE_LEITURA = 200;
const CONCLUIDAS_VISIVEIS = 10;

export interface TarefaDoAluno {
  id: number;
  tipo: 'aula' | 'jogo';
  titulo: string;
  instrucao: string | null;
  comeca_em: string;
  prazo: string;
  status: StatusDoAluno;
  feita_em: string | null;
  com_atraso: boolean;
  aula_id: number | null;
  modulo_id: number | null;
  game_key: string | null;
}

export interface MinhasTarefas {
  pendentes: TarefaDoAluno[];
  concluidas: TarefaDoAluno[];
}

function paraAluno(
  tarefa: TurmaTarefa,
  alvos: Alvos,
  feitaEm: Date | null,
  agora: Date,
): TarefaDoAluno {
  return {
    id: tarefa.id,
    tipo: tarefa.tipo,
    titulo: tituloDe(tarefa, alvos),
    instrucao: tarefa.instrucao,
    comeca_em: tarefa.comeca_em.toISOString(),
    prazo: tarefa.prazo.toISOString(),
    status: statusDoAluno(feitaEm, tarefa.prazo, agora),
    feita_em: dataDeConclusao(feitaEm),
    com_atraso: statusNaTurma(feitaEm, tarefa.prazo) === 'atrasada',
    aula_id: tarefa.aula_id,
    modulo_id: moduloDe(tarefa, alvos),
    game_key: tarefa.game_key,
  };
}

/**
 * Tarefas do próprio aluno: só da turma ativa em que ele está, a partir do
 * início de cada tarefa. Nenhum dado de colegas sai daqui.
 */
@Injectable()
export class MinhasTarefasService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
  ) {}

  async listar(usuarioId: number): Promise<MinhasTarefas> {
    const turma = await this.turmaDoAluno(usuarioId);
    if (!turma) return { pendentes: [], concluidas: [] };
    const manager = this.dataSource.manager;
    const agora = new Date();
    const tarefas = await manager.getRepository(TurmaTarefa).find({
      where: {
        turma_id: turma.id,
        status: 'aberta',
        comeca_em: LessThanOrEqual(agora),
        prazo: MoreThanOrEqual(
          new Date(agora.getTime() - DIAS_ATRASADA_VISIVEL * DIA_MS),
        ),
      },
      order: { prazo: 'ASC', id: 'ASC' },
      take: LIMITE_LEITURA,
    });
    const [feitas, alvos] = await Promise.all([
      conclusoes(manager, tarefas, [usuarioId]),
      carregarAlvos(manager, tarefas),
    ]);
    const pendentes: TarefaDoAluno[] = [];
    const concluidas: TarefaDoAluno[] = [];
    for (const tarefa of tarefas) {
      const feitaEm = feitas.get(tarefa.id)?.get(usuarioId) ?? null;
      if (!visivelParaAluno(tarefa, feitaEm, agora)) continue;
      const item = paraAluno(tarefa, alvos, feitaEm, agora);
      (item.status === 'feita' ? concluidas : pendentes).push(item);
    }
    concluidas.sort((a, b) =>
      (b.feita_em ?? '').localeCompare(a.feita_em ?? ''),
    );
    return { pendentes, concluidas: concluidas.slice(0, CONCLUIDAS_VISIVEIS) };
  }

  /** Papel e escola vêm do banco; turma arquivada ou de outra escola não mostra nada. */
  private async turmaDoAluno(usuarioId: number): Promise<Turma | null> {
    const ator = await this.acesso.carregarAtor(usuarioId);
    if (ator.role !== Role.USER || !ator.empresa_id) return null;
    const manager = this.dataSource.manager;
    const vinculo = await manager
      .getRepository(TurmaAluno)
      .findOne({ where: { usuario_id: ator.id } });
    if (!vinculo) return null;
    const turma = await manager.getRepository(Turma).findOne({
      where: { id: vinculo.turma_id, empresa_id: ator.empresa_id },
    });
    return turma?.ativa ? turma : null;
  }
}
