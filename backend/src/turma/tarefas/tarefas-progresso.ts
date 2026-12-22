import { EntityManager, In } from 'typeorm';
import { Role } from '../../auth/roles.enum';
import { Usuario } from '../../usuario/usuario.entity';
import { UsuarioAula } from '../../conteudo/usuario-aula/usuario-aula.entity';
import { ArcadeRun } from '../../arcade/entities/arcade-run.entity';
import { TurmaAluno } from '../entities/turma-aluno.entity';
import { TurmaTarefa } from './turma-tarefa.entity';

/** Alunos ativos da turma (mesma regra do aviso manual): papel aluno, conta ativa, mesma escola. */
export async function alunosAtivos(
  manager: EntityManager,
  turmaId: number,
  empresaId: number,
): Promise<Array<{ id: number; name: string; nickname: string | null }>> {
  const linhas = await manager
    .getRepository(Usuario)
    .createQueryBuilder('u')
    .select('u.id', 'id')
    .addSelect('u.name', 'name')
    .addSelect('u.nickname', 'nickname')
    .innerJoin(
      TurmaAluno,
      'ta',
      'ta.usuario_id = u.id AND ta.turma_id = :turmaId',
      { turmaId },
    )
    .where('u.role = :role', { role: Role.USER })
    .andWhere('u.active = 1')
    .andWhere('u.empresa_id = :empresaId', { empresaId })
    .orderBy('u.name', 'ASC')
    .addOrderBy('u.id', 'ASC')
    .getRawMany<{
      id: number | string;
      name: string;
      nickname: string | null;
    }>();
  return linhas.map((linha) => ({
    id: Number(linha.id),
    name: linha.name,
    nickname: linha.nickname ?? null,
  }));
}

/**
 * Quando cada aluno fez cada tarefa (`tarefaId -> usuarioId -> data`).
 * Aula: conclusão em `usuario_aula`, mesmo anterior à tarefa (conta no prazo;
 * conclusão antiga sem data também). Jogo: primeira partida terminada do jogo
 * desde o início da tarefa (`arcade_run` concluída e com `submitted_at`).
 */
export async function conclusoes(
  manager: EntityManager,
  tarefas: TurmaTarefa[],
  alunoIds: number[],
): Promise<Map<number, Map<number, Date>>> {
  const resultado = new Map<number, Map<number, Date>>(
    tarefas.map((tarefa) => [tarefa.id, new Map<number, Date>()]),
  );
  if (!tarefas.length || !alunoIds.length) return resultado;

  const deAula = tarefas.filter((t) => t.tipo === 'aula' && t.aula_id);
  if (deAula.length) {
    const aulaIds = [...new Set(deAula.map((t) => t.aula_id!))];
    const linhas = await manager.getRepository(UsuarioAula).find({
      select: { usuario_id: true, aula_id: true, completed_at: true },
      where: {
        aula_id: In(aulaIds),
        usuario_id: In(alunoIds),
        completed: true,
      },
    });
    for (const tarefa of deAula) {
      const mapa = resultado.get(tarefa.id)!;
      for (const linha of linhas) {
        if (linha.aula_id !== tarefa.aula_id) continue;
        mapa.set(
          linha.usuario_id,
          linha.completed_at ? new Date(linha.completed_at) : new Date(0),
        );
      }
    }
  }

  for (const tarefa of tarefas) {
    if (tarefa.tipo !== 'jogo' || !tarefa.game_key) continue;
    const linhas = await manager
      .getRepository(ArcadeRun)
      .createQueryBuilder('r')
      .select('r.usuario_id', 'usuario_id')
      .addSelect('MIN(r.submitted_at)', 'feita_em')
      .where('r.slug = :slug', { slug: tarefa.game_key })
      .andWhere('r.usuario_id IN (:...alunoIds)', { alunoIds })
      .andWhere('r.completed = 1')
      .andWhere('r.submitted_at IS NOT NULL')
      .andWhere('r.submitted_at >= :inicio', { inicio: tarefa.comeca_em })
      .groupBy('r.usuario_id')
      .getRawMany<{ usuario_id: number | string; feita_em: Date | string }>();
    const mapa = resultado.get(tarefa.id)!;
    for (const linha of linhas)
      mapa.set(Number(linha.usuario_id), new Date(linha.feita_em));
  }
  return resultado;
}
