import { EntityManager } from 'typeorm';
import { ArcadeRun } from '../../arcade/entities/arcade-run.entity';
import { alunosAtivos } from '../tarefas/tarefas-progresso';
import { TurmaDesafio } from './turma-desafio.entity';
import { contribuicao, somarComTeto } from './desafios-regras';

export interface ProgressoDesafio {
  /** Partidas que contam (com o teto de 5 por aluno). */
  total: number;
  alunos_ativos: number;
  /** Alunos ativos com pelo menos uma partida contada. */
  alunos_que_jogaram: number;
  /** usuarioId -> partidas concluídas no desafio (sem teto). */
  porAluno: Map<number, number>;
}

/**
 * Partidas concluídas (`arcade_run.completed = 1`) do jogo do desafio,
 * enviadas entre o início do desafio e o fim da semana, por aluno.
 */
export async function partidasPorAluno(
  manager: EntityManager,
  desafio: Pick<TurmaDesafio, 'game_key' | 'comeca_em' | 'termina_em'>,
  alunoIds: number[],
): Promise<Map<number, number>> {
  const mapa = new Map<number, number>();
  if (!alunoIds.length) return mapa;
  const linhas = await manager
    .getRepository(ArcadeRun)
    .createQueryBuilder('r')
    .select('r.usuario_id', 'usuario_id')
    .addSelect('COUNT(*)', 'partidas')
    .where('r.slug = :slug', { slug: desafio.game_key })
    .andWhere('r.usuario_id IN (:...alunoIds)', { alunoIds })
    .andWhere('r.completed = 1')
    .andWhere('r.submitted_at IS NOT NULL')
    .andWhere('r.submitted_at >= :inicio', { inicio: desafio.comeca_em })
    .andWhere('r.submitted_at < :fim', { fim: desafio.termina_em })
    .groupBy('r.usuario_id')
    .getRawMany<{ usuario_id: number | string; partidas: number | string }>();
  for (const linha of linhas)
    mapa.set(Number(linha.usuario_id), Number(linha.partidas));
  return mapa;
}

/** Progresso ao vivo sobre os alunos ativos de hoje da turma. */
export async function progressoAoVivo(
  manager: EntityManager,
  desafio: TurmaDesafio,
  empresaId: number,
): Promise<ProgressoDesafio> {
  const alunos = await alunosAtivos(manager, desafio.turma_id, empresaId);
  const porAluno = await partidasPorAluno(
    manager,
    desafio,
    alunos.map((aluno) => aluno.id),
  );
  return {
    total: somarComTeto(porAluno.values()),
    alunos_ativos: alunos.length,
    alunos_que_jogaram: [...porAluno.values()].filter(
      (n) => contribuicao(n) > 0,
    ).length,
    porAluno,
  };
}
