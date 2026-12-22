import { And, EntityManager, IsNull, LessThan, MoreThanOrEqual } from 'typeorm';
import { Empresa } from '../empresa/empresa.entity';
import { Usuario } from '../usuario/usuario.entity';
import { Turma } from '../turma/entities/turma.entity';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { TurmaTarefa } from '../turma/tarefas/turma-tarefa.entity';
import { TurmaDesafio } from '../turma/desafios/turma-desafio.entity';
import { conclusoes } from '../turma/tarefas/tarefas-progresso';
import { nomesDosJogos } from '../turma/desafios/desafios-leitura';
import { Certificado } from '../certificado/certificado.entity';
import { Role } from '../auth/roles.enum';
import { primeiroNome } from './responsaveis-regras';

/**
 * Leituras do resumo semanal e do relatório do responsável. Tudo é do próprio
 * aluno: contagens dele, tarefas da turma dele e, da turma, só a medalha do
 * desafio (sem nome nem número de colega). Nenhuma leitura devolve e-mail,
 * telefone, nome completo ou dados de outro aluno.
 */

export interface AlunoDoResponsavel {
  id: number;
  primeiro_nome: string;
  escola: string | null;
  turma: Turma | null;
}

/** Aluno ativo, não anonimizado e com papel de aluno; senão `null` (nada é mostrado). */
export async function carregarAluno(
  manager: EntityManager,
  alunoId: number,
): Promise<AlunoDoResponsavel | null> {
  const aluno = await manager
    .getRepository(Usuario)
    .findOne({ where: { id: alunoId } });
  if (
    !aluno ||
    !aluno.active ||
    aluno.anonimizado_em ||
    aluno.role !== Role.USER ||
    !aluno.empresa_id
  )
    return null;
  const [empresa, vinculo] = await Promise.all([
    manager.getRepository(Empresa).findOne({ where: { id: aluno.empresa_id } }),
    manager
      .getRepository(TurmaAluno)
      .findOne({ where: { usuario_id: aluno.id } }),
  ]);
  const turma = vinculo
    ? await manager.getRepository(Turma).findOne({
        where: { id: vinculo.turma_id, empresa_id: aluno.empresa_id },
      })
    : null;
  return {
    id: aluno.id,
    primeiro_nome: primeiroNome(aluno),
    escola: empresa?.nome ?? null,
    turma: turma?.ativa ? turma : null,
  };
}

export interface ResumoDoPeriodo {
  aulas_concluidas: number;
  jogos_jogados: number;
  xp_ganho: number;
  tarefas_feitas: number;
  tarefas_atrasadas: number;
  /** Nome do jogo do desafio da semana em que a turma ganhou a medalha. */
  medalha_desafio: string | null;
  certificados_novos: string[];
}

async function contar(
  manager: EntityManager,
  sql: string,
  parametros: unknown[],
): Promise<number> {
  const [linha] = await manager.query<Array<{ n: number | string | null }>>(
    sql,
    parametros,
  );
  return Number(linha?.n ?? 0) || 0;
}

/**
 * Números do aluno entre `inicio` e `fim` (exclusivo). Tarefas: as de prazo no
 * período; feitas = concluídas, atrasadas = prazo já passou sem conclusão.
 * `semanaDesafio` (segunda `YYYY-MM-DD`) traz a medalha do desafio daquela semana.
 */
export async function resumoDoPeriodo(
  manager: EntityManager,
  aluno: AlunoDoResponsavel,
  periodo: { inicio: Date; fim: Date; semanaDesafio?: string },
  agora: Date,
): Promise<ResumoDoPeriodo> {
  const { inicio, fim } = periodo;
  const [aulas, jogos, xp, certificados] = await Promise.all([
    contar(
      manager,
      'SELECT COUNT(*) AS n FROM usuario_aula WHERE usuario_id = ? AND completed = 1 AND completed_at >= ? AND completed_at < ?',
      [aluno.id, inicio, fim],
    ),
    contar(
      manager,
      'SELECT COUNT(*) AS n FROM arcade_run WHERE usuario_id = ? AND completed = 1 AND submitted_at >= ? AND submitted_at < ?',
      [aluno.id, inicio, fim],
    ),
    contar(
      manager,
      'SELECT COALESCE(SUM(xp), 0) AS n FROM activity_completion WHERE usuario_id = ? AND created_at >= ? AND created_at < ?',
      [aluno.id, inicio, fim],
    ),
    manager.getRepository(Certificado).find({
      select: { id: true, modulo_titulo: true },
      where: {
        usuario_id: aluno.id,
        revogado_em: IsNull(),
        emitido_em: And(MoreThanOrEqual(inicio), LessThan(fim)),
      },
      order: { emitido_em: 'ASC', id: 'ASC' },
    }),
  ]);
  const resumo: ResumoDoPeriodo = {
    aulas_concluidas: aulas,
    jogos_jogados: jogos,
    xp_ganho: xp,
    tarefas_feitas: 0,
    tarefas_atrasadas: 0,
    medalha_desafio: null,
    certificados_novos: certificados.map((c) => c.modulo_titulo),
  };
  if (!aluno.turma) return resumo;
  const turmaId = aluno.turma.id;
  const tarefas = await manager.getRepository(TurmaTarefa).find({
    where: {
      turma_id: turmaId,
      status: 'aberta',
      prazo: MoreThanOrEqual(inicio),
    },
    order: { prazo: 'ASC', id: 'ASC' },
    take: 200,
  });
  const doPeriodo = tarefas.filter(
    (tarefa) => tarefa.prazo < fim && tarefa.comeca_em <= agora,
  );
  if (doPeriodo.length) {
    const feitas = await conclusoes(manager, doPeriodo, [aluno.id]);
    for (const tarefa of doPeriodo) {
      if (feitas.get(tarefa.id)?.has(aluno.id)) resumo.tarefas_feitas++;
      else if (tarefa.prazo <= agora) resumo.tarefas_atrasadas++;
    }
  }
  if (periodo.semanaDesafio) {
    const desafio = await manager.getRepository(TurmaDesafio).findOne({
      where: {
        turma_id: turmaId,
        semana_inicio: periodo.semanaDesafio,
        status: 'concluido',
      },
    });
    if (desafio)
      resumo.medalha_desafio =
        (await nomesDosJogos(manager, [desafio.game_key])).get(
          desafio.game_key,
        ) ?? 'Jogo';
  }
  return resumo;
}
