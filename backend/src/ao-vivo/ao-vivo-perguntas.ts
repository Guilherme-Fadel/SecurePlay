import { BadRequestException } from '@nestjs/common';
import { randomInt } from 'crypto';
import { EntityManager } from 'typeorm';
import { Challenge } from '../challenge/challenge.entity';
import { AulaQuiz } from '../conteudo/aula-quiz/aula-quiz.entity';
import { Question } from '../question/question.entity';
import { presentQuestion } from '../arcade/games/quiz-relampago.handler';
import { Turma } from '../turma/entities/turma.entity';
import { carregarJornada } from '../turma/jornada-edicao-leitura';
import { jogosDaEscola } from '../turma/tarefas/tarefas-leitura';
import { MAX_PERGUNTAS } from './ao-vivo-regras';
import type { FonteTipo, PerguntaSala } from './ao-vivo.tipos';

export const QUIZ_RELAMPAGO = 'quiz-relampago';
export const FONTE_INDISPONIVEL =
  'Essas perguntas não estão disponíveis para esta turma';

export interface AulaComQuiz {
  aula_id: number;
  titulo: string;
  modulo_titulo: string;
  perguntas: number;
}

export interface TemaDoBanco {
  id: number;
  titulo: string;
  perguntas: number;
}

/** Perguntas válidas para jogar ao vivo: 2 a 6 alternativas e a certa entre elas. */
function valida(texto: unknown, opcoes: unknown, correta: unknown): boolean {
  return (
    typeof texto === 'string' &&
    !!texto.trim() &&
    Array.isArray(opcoes) &&
    opcoes.length >= 2 &&
    opcoes.length <= 6 &&
    opcoes.every((o) => typeof o === 'string' && !!o.trim()) &&
    Number.isInteger(correta) &&
    (correta as number) >= 0 &&
    (correta as number) < opcoes.length
  );
}

/** Aulas ativas da jornada da turma que têm quiz publicado (`aula_quiz`). */
export async function aulasComQuiz(
  manager: EntityManager,
  turmaId: number,
): Promise<AulaComQuiz[]> {
  const jornada = await carregarJornada(manager, turmaId);
  const aulas = jornada.modulos.flatMap(({ modulo, aulas }) =>
    aulas.map((aula) => ({ aula, modulo })),
  );
  if (!aulas.length) return [];
  const contagem = await manager
    .getRepository(AulaQuiz)
    .createQueryBuilder('q')
    .select('q.aula_id', 'aula_id')
    .addSelect('COUNT(*)', 'total')
    .where('q.aula_id IN (:...ids)', { ids: aulas.map((a) => a.aula.id) })
    .groupBy('q.aula_id')
    .getRawMany<{ aula_id: number | string; total: number | string }>();
  const porAula = new Map(
    contagem.map((linha) => [Number(linha.aula_id), Number(linha.total)]),
  );
  return aulas
    .filter(({ aula }) => (porAula.get(aula.id) ?? 0) > 0)
    .map(({ aula, modulo }) => ({
      aula_id: aula.id,
      titulo: aula.title,
      modulo_titulo: modulo.title,
      perguntas: Math.min(MAX_PERGUNTAS, porAula.get(aula.id) ?? 0),
    }));
}

/** Temas (desafios ativos) do banco do Quiz Relâmpago, se o jogo está liberado na escola. */
export async function temasDoBanco(
  manager: EntityManager,
  empresaId: number,
): Promise<TemaDoBanco[]> {
  const jogos = await jogosDaEscola(manager, empresaId);
  if (!jogos.some((jogo) => jogo.slug === QUIZ_RELAMPAGO)) return [];
  const linhas = await manager
    .getRepository(Challenge)
    .createQueryBuilder('c')
    .innerJoin(Question, 'q', 'q.challenge_id = c.id')
    .select('c.id', 'id')
    .addSelect('c.title', 'titulo')
    .addSelect('COUNT(q.id)', 'total')
    .where('c.active = :ativo', { ativo: true })
    .groupBy('c.id')
    .addGroupBy('c.title')
    .orderBy('c.id', 'ASC')
    .getRawMany<{
      id: number | string;
      titulo: string;
      total: number | string;
    }>();
  return linhas.map((linha) => ({
    id: Number(linha.id),
    titulo: linha.titulo,
    perguntas: Math.min(MAX_PERGUNTAS, Number(linha.total)),
  }));
}

function embaralhar<T>(lista: T[]): T[] {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

/**
 * Perguntas da sala, com a resposta certa (ficam só no servidor). A fonte é conferida
 * contra a turma: aula fora da jornada ou tema fora do banco liberado é recusado.
 */
export async function carregarPerguntas(
  manager: EntityManager,
  turma: Turma,
  pedido: { fonte: FonteTipo; fonteId: number; quantidade?: number },
): Promise<{ titulo: string; perguntas: PerguntaSala[] }> {
  const { fonte, fonteId } = pedido;
  const limite = Math.min(
    MAX_PERGUNTAS,
    Math.max(1, pedido.quantidade ?? MAX_PERGUNTAS),
  );
  if (fonte === 'aula') {
    const aula = (await aulasComQuiz(manager, turma.id)).find(
      (item) => item.aula_id === fonteId,
    );
    if (!aula) throw new BadRequestException(FONTE_INDISPONIVEL);
    const linhas = await manager.getRepository(AulaQuiz).find({
      where: { aula_id: fonteId },
      order: { order: 'ASC', id: 'ASC' },
    });
    const perguntas = linhas
      .filter((q) => valida(q.text, q.options, q.correct_index))
      .slice(0, limite)
      .map((q) => ({
        texto: q.text.trim(),
        alternativas: q.options.map((o) => o.trim()),
        correta: q.correct_index,
      }));
    if (!perguntas.length) throw new BadRequestException(FONTE_INDISPONIVEL);
    return { titulo: aula.titulo, perguntas };
  }
  const tema = (await temasDoBanco(manager, turma.empresa_id)).find(
    (item) => item.id === fonteId,
  );
  if (!tema) throw new BadRequestException(FONTE_INDISPONIVEL);
  const linhas = await manager
    .getRepository(Question)
    .find({ where: { challenge_id: fonteId } });
  const perguntas = embaralhar(
    linhas.filter((q) => valida(q.text, q.options, q.correct_index)),
  )
    .slice(0, limite)
    .map((q) => {
      // Mesmo texto infantil que o Quiz Relâmpago mostra para as perguntas antigas.
      const apresentada = presentQuestion(q);
      return {
        texto: apresentada.text.trim(),
        alternativas: apresentada.options.map((o) => o.trim()),
        correta: q.correct_index,
      };
    });
  if (!perguntas.length) throw new BadRequestException(FONTE_INDISPONIVEL);
  return { titulo: tema.titulo, perguntas };
}
