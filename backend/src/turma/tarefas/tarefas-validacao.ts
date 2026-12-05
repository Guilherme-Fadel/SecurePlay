import { BadRequestException, ConflictException } from '@nestjs/common';
import { EntityManager, MoreThan } from 'typeorm';
import { FormatoConteudo } from '../../conteudo/aula/aula.entity';
import { Turma } from '../entities/turma.entity';
import { carregarJornada } from '../jornada-edicao-leitura';
import { TurmaTarefa } from './turma-tarefa.entity';
import { jogosDaEscola } from './tarefas-leitura';
import { LIMITE_TAREFAS_ABERTAS } from './tarefas-regras';

export type AlvoValidado =
  | { aula_id: number; game_key: null }
  | { aula_id: null; game_key: string };

/** Abertas = não canceladas e com prazo no futuro; chamar com a turma travada. */
export async function assertLimiteDeAbertas(
  manager: EntityManager,
  turmaId: number,
  agora: Date,
): Promise<void> {
  const abertas = await manager.getRepository(TurmaTarefa).count({
    where: { turma_id: turmaId, status: 'aberta', prazo: MoreThan(agora) },
  });
  if (abertas >= LIMITE_TAREFAS_ABERTAS)
    throw new ConflictException(
      `A turma já tem ${LIMITE_TAREFAS_ABERTAS} tarefas abertas. Cancele alguma ou espere uma vencer.`,
    );
}

/**
 * Aula ativa, publicada, dentro da jornada da turma e aberta (ou com abertura
 * agendada) até o início da tarefa. Aula ainda trancada nesse momento é
 * recusada: o aluno não conseguiria fazer a tarefa.
 */
export async function validarAula(
  manager: EntityManager,
  turma: Turma,
  aulaId: number | undefined,
  comecaEm: Date,
): Promise<AlvoValidado> {
  if (!aulaId) throw new BadRequestException('Escolha uma aula');
  const jornada = await carregarJornada(manager, turma.id);
  const aula = jornada.modulos
    .flatMap((modulo) => modulo.aulas)
    .find((item) => item.id === aulaId);
  if (!aula)
    throw new BadRequestException('Escolha uma aula da jornada da turma');
  if (
    aula.formato_conteudo === FormatoConteudo.BLOCOS &&
    !aula.versao_publicada_id
  )
    throw new BadRequestException('Esta aula ainda não foi publicada');
  const abreEm = jornada.aberturas.get(aula.id);
  if (!abreEm)
    throw new ConflictException(
      'Esta aula ainda está fechada para a turma. Abra ou agende a aula na Jornada antes de criar a tarefa.',
    );
  if (abreEm.getTime() > comecaEm.getTime())
    throw new ConflictException(
      'Esta aula só abre para a turma depois do início da tarefa. Comece a tarefa depois da abertura ou abra a aula na Jornada.',
    );
  return { aula_id: aula.id, game_key: null };
}

export async function validarJogo(
  manager: EntityManager,
  turma: Turma,
  gameKey: string | undefined,
): Promise<AlvoValidado> {
  if (!gameKey) throw new BadRequestException('Escolha um jogo');
  const jogos = await jogosDaEscola(manager, turma.empresa_id);
  if (!jogos.some((jogo) => jogo.slug === gameKey))
    throw new BadRequestException('Escolha um jogo liberado para a escola');
  return { aula_id: null, game_key: gameKey };
}
