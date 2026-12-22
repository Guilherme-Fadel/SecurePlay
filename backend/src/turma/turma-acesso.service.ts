import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Role } from '../auth/roles.enum';
import {
  type Capacidade,
  ehDaPlataforma,
  pode,
  veTodaAEscola,
} from '../auth/permissoes';
import { Usuario } from '../usuario/usuario.entity';
import { Turma } from './entities/turma.entity';
import { TurmaProfessor } from './entities/turma-professor.entity';

export interface Ator {
  id: number;
  role: Role;
  empresa_id: number | null;
}

export const TURMA_NAO_ENCONTRADA = 'Turma não encontrada';

/** Escopo de turma decidido no servidor: papel e empresa vêm do banco, nunca do corpo. */
@Injectable()
export class TurmaAcessoService {
  constructor(@Inject('DATA_SOURCE') private readonly dataSource: DataSource) {}

  async carregarAtor(userId: number, manager?: EntityManager): Promise<Ator> {
    const usuario = await (manager ?? this.dataSource.manager)
      .getRepository(Usuario)
      .findOne({ where: { id: userId } });
    if (!usuario || !usuario.active)
      throw new ForbiddenException('Acesso indisponível');
    return {
      id: usuario.id,
      role: usuario.role,
      empresa_id: usuario.empresa_id ?? null,
    };
  }

  /**
   * Ver a turma: professor vinculado, direção e coordenação da escola, plataforma
   * e suporte (só leitura). Fora do escopo = 404.
   */
  async assertPodeVerTurma(
    ator: Ator,
    turmaId: number,
    opcoes: { manager?: EntityManager } = {},
  ): Promise<Turma> {
    return this.assertNoEscopo(ator, turmaId, 'turma.ver', opcoes);
  }

  /**
   * Editar o pedagógico (jornada, aulas, tarefas, desafios, ao vivo, nível):
   * professor vinculado, direção, coordenação e plataforma. Suporte = 403.
   */
  async assertPodeEditarJornada(
    ator: Ator,
    turmaId: number,
    opcoes: { manager?: EntityManager; lock?: boolean } = {},
  ): Promise<Turma> {
    return this.assertNoEscopo(
      ator,
      turmaId,
      'turma.editar_pedagogico',
      opcoes,
    );
  }

  /**
   * Gerir os alunos da turma (planilha, convites em lote, redefinição de acesso,
   * responsáveis): professor vinculado, direção e plataforma. Coordenação e
   * suporte = 403.
   */
  async assertPodeGerirAlunos(
    ator: Ator,
    turmaId: number,
    opcoes: { manager?: EntityManager; lock?: boolean } = {},
  ): Promise<Turma> {
    return this.assertNoEscopo(ator, turmaId, 'turma.gerir_alunos', opcoes);
  }

  private async assertNoEscopo(
    ator: Ator,
    turmaId: number,
    capacidade: Capacidade,
    opcoes: { manager?: EntityManager; lock?: boolean },
  ): Promise<Turma> {
    if (!pode(ator, capacidade)) {
      // Quem enxerga turmas mas não pode esta ação recebe 403; os demais, 404.
      if (pode(ator, 'turma.ver'))
        throw new ForbiddenException('Acesso indisponível');
      throw new NotFoundException(TURMA_NAO_ENCONTRADA);
    }
    const source = opcoes.manager ?? this.dataSource.manager;
    const turma = await source.getRepository(Turma).findOne({
      where: { id: turmaId },
      ...(opcoes.lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!turma) throw new NotFoundException(TURMA_NAO_ENCONTRADA);
    if (ehDaPlataforma(ator.role)) return turma;
    const mesmaEscola =
      ator.empresa_id !== null && ator.empresa_id === turma.empresa_id;
    if (veTodaAEscola(ator.role) && mesmaEscola) return turma;
    if (
      ator.role === Role.TEACHER &&
      mesmaEscola &&
      (await source.getRepository(TurmaProfessor).exists({
        where: { turma_id: turma.id, usuario_id: ator.id },
      }))
    )
      return turma;
    throw new NotFoundException(TURMA_NAO_ENCONTRADA);
  }
}
