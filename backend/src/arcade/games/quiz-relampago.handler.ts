import { ConflictException, Injectable, Inject } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { Repository } from 'typeorm';
import { Question } from '../../question/question.entity';
import {
  Challenge,
  ChallengeDifficulty,
} from '../../challenge/challenge.entity';
import { UsuarioChallenge } from '../../usuario-challenge/usuario-challenge.entity';
import { GameHandler, GameRun, GameCorrection } from './game-handler';
import { SubmitRunDto } from '../dto/arcade.dto';
import type { DificuldadePartida } from '../nivel/nivel-regras';
const QUIZ_SIZE = 8;
const QUIZ_SECONDS = 60;
/** Enunciado "curto" para 6 a 8 anos: preferido no sorteio, sem excluir os demais. */
export const QUIZ_TEXTO_CURTO = 90;

/**
 * Parâmetros do Quiz Relâmpago por nível (J8). O nível médio de 9 a 10 anos é o jogo de
 * antes. Não há perguntas próprias por nível: usa a dificuldade do desafio de origem
 * (`challenge.difficulty`) como preferência no sorteio, sem bloquear o pool.
 */
export interface ParametrosQuiz {
  perguntas: number;
  /** Máximo de alternativas mostradas; `null` = todas as da pergunta. */
  alternativas: number | null;
  segundos: number;
  /** Dificuldades de desafio sorteadas primeiro; vazio = sem preferência. */
  preferir: ChallengeDifficulty[];
  textoCurto: boolean;
}

export function parametrosQuiz(d: DificuldadePartida): ParametrosQuiz {
  const { INICIANTE, INTERMEDIARIO, AVANCADO } = ChallengeDifficulty;
  if (d.faixa === '6-8')
    return d.nivel === 1
      ? {
          perguntas: 5,
          alternativas: 3,
          segundos: 100,
          preferir: [INICIANTE],
          textoCurto: true,
        }
      : {
          perguntas: 6,
          alternativas: 3,
          segundos: 80,
          preferir: [INICIANTE, INTERMEDIARIO],
          textoCurto: true,
        };
  if (d.nivel === 1)
    return {
      perguntas: 6,
      alternativas: 3,
      segundos: 90,
      preferir: [INICIANTE],
      textoCurto: false,
    };
  if (d.nivel === 3)
    return {
      perguntas: QUIZ_SIZE,
      alternativas: null,
      segundos: 45,
      preferir: [AVANCADO, INTERMEDIARIO],
      textoCurto: false,
    };
  return {
    perguntas: QUIZ_SIZE,
    alternativas: null,
    segundos: QUIZ_SECONDS,
    preferir: [],
    textoCurto: false,
  };
}

/**
 * Tira distratores ao acaso até `maximo` alternativas, mantendo a ordem e a certa.
 * Devolve o novo índice da resposta certa.
 */
export function reduzirAlternativas(
  options: string[],
  correctIndex: number,
  maximo: number | null,
  sortear: (limite: number) => number = randomInt,
): { options: string[]; correctIndex: number } {
  if (
    maximo === null ||
    options.length <= maximo ||
    correctIndex < 0 ||
    correctIndex >= options.length
  )
    return { options, correctIndex };
  const erradas = options.map((_, i) => i).filter((i) => i !== correctIndex);
  while (erradas.length > maximo - 1)
    erradas.splice(sortear(erradas.length), 1);
  const ficam = [...erradas, correctIndex].sort((a, b) => a - b);
  return {
    options: ficam.map((i) => options[i]),
    correctIndex: ficam.indexOf(correctIndex),
  };
}
export const QUIZ_POOL_LOCKED_MESSAGE =
  'Conclua mais desafios diários para liberar o Quiz Relâmpago.';
const COMBO_BONUS_PER_STREAK = 2;
interface QuizAnswerKey {
  correct: Record<number, number>;
  /** Explicação pedagógica de cada pergunta, mostrada na revisão depois da rodada. */
  explanation?: Record<number, string>;
  order: number[];
}

const LEGACY_QUESTION_PRESENTATION: Array<{
  text: string;
  options: string[];
  correctIndex: number;
  replacement: { text: string; options: string[] };
}> = [
  {
    text: 'Qual senha e mais segura?',
    options: ['senha123', 'P@ssw0rd!2024xY', '12345678', 'qwerty'],
    correctIndex: 1,
    replacement: {
      text: 'Qual senha seria mais difícil de adivinhar no seu jogo de faz de conta?',
      options: [
        'senha123',
        'Uma frase longa e diferente, criada com ajuda de um adulto',
        '12345678',
        'qwerty',
      ],
    },
  },
  {
    text: 'Com que frequencia trocar senhas criticas?',
    options: [
      'Nunca',
      'Periodicamente ou apos incidente',
      'A cada hora',
      'So uma vez',
    ],
    correctIndex: 1,
    replacement: {
      text: 'Se alguém descobrir a senha do seu jogo, o que você deve fazer?',
      options: [
        'Nunca contar a ninguém',
        'Trocar com ajuda de um adulto',
        'Trocar a cada hora',
        'Esperar sem avisar',
      ],
    },
  },
  {
    text: 'O que MFA adiciona a autenticacao?',
    options: [
      'Mais senhas',
      'Uma camada extra de verificacao',
      'Menos seguranca',
      'Nada',
    ],
    correctIndex: 1,
    replacement: {
      text: 'O que ajuda a proteger uma conta além da senha?',
      options: [
        'Mais senhas',
        'Uma etapa extra de confirmação',
        'Menos segurança',
        'Nada',
      ],
    },
  },
];

export function presentQuestion(
  question: Question,
): Pick<Question, 'text' | 'options'> {
  const legacy = LEGACY_QUESTION_PRESENTATION.find(
    (entry) =>
      question.text === entry.text &&
      JSON.stringify(question.options) === JSON.stringify(entry.options) &&
      question.correct_index === entry.correctIndex,
  );
  return legacy
    ? legacy.replacement
    : { text: question.text, options: question.options };
}
@Injectable()
export class QuizRelampagoHandler implements GameHandler {
  readonly roundSize: number = QUIZ_SIZE;
  constructor(
    @Inject('QUESTION_REPOSITORY')
    private readonly questionRepository: Repository<Question>,
  ) {}
  /** Tamanho da rodada no nível do aluno (card do jogo). */
  roundSizeFor(dificuldade: DificuldadePartida): number {
    return parametrosQuiz(dificuldade).perguntas;
  }
  roundSecondsFor(dificuldade: DificuldadePartida): number {
    return parametrosQuiz(dificuldade).segundos;
  }
  /**
   * Só perguntas de desafios que o aluno já concluiu: estudo antes de jogo (D3). O nível
   * só muda a ordem do sorteio (preferência), nunca libera pergunta de desafio não feito.
   */
  protected async pickQuestions(
    size: number,
    usuarioId: number,
    params?: ParametrosQuiz,
  ): Promise<Question[]> {
    const query = this.questionRepository
      .createQueryBuilder('q')
      .innerJoin(
        UsuarioChallenge,
        'uc',
        'uc.challenge_id = q.challenge_id AND uc.usuario_id = :usuarioId AND uc.completed = :completed',
        { usuarioId, completed: true },
      );
    const ordem: string[] = [];
    if (params?.preferir.length) {
      query.innerJoin(Challenge, 'c', 'c.id = q.challenge_id');
      // Valores do enum (constantes do servidor), nunca vindos do cliente.
      const lista = params.preferir.map((d) => `'${d}'`).join(', ');
      ordem.push(`CASE WHEN c.difficulty IN (${lista}) THEN 0 ELSE 1 END`);
    }
    if (params?.textoCurto)
      ordem.push(
        `CASE WHEN CHAR_LENGTH(q.text) <= ${QUIZ_TEXTO_CURTO} THEN 0 ELSE 1 END`,
      );
    if (!ordem.length) return query.orderBy('RAND()').limit(size).getMany();
    query.orderBy(ordem[0], 'ASC');
    for (const expressao of ordem.slice(1)) query.addOrderBy(expressao, 'ASC');
    return query.addOrderBy('RAND()').limit(size).getMany();
  }
  /** Sem `dificuldade` (testes e chamadas antigas): o jogo de antes do J8. */
  async buildRun(
    usuarioId: number,
    dificuldade?: DificuldadePartida,
  ): Promise<GameRun> {
    const params = dificuldade ? parametrosQuiz(dificuldade) : undefined;
    const size = params?.perguntas ?? this.roundSize;
    const questions = await this.pickQuestions(size, usuarioId, params);
    if (questions.length < size)
      throw new ConflictException(QUIZ_POOL_LOCKED_MESSAGE);
    const correct: Record<number, number> = {};
    const explanation: Record<number, string> = {};
    const order: number[] = [];
    const presented: Array<{ id: number; text: string; options: string[] }> =
      [];
    for (const q of questions) {
      const shown = presentQuestion(q);
      const reduced = reduzirAlternativas(
        shown.options,
        q.correct_index,
        params?.alternativas ?? null,
      );
      correct[q.id] = reduced.correctIndex;
      if (q.explanation) explanation[q.id] = q.explanation;
      order.push(q.id);
      presented.push({ id: q.id, text: shown.text, options: reduced.options });
    }
    const payload = {
      questions: presented,
      ...(params ? { tempoSegundos: params.segundos } : {}),
    };
    const answerKey: QuizAnswerKey = { correct, explanation, order };
    return { payload, answerKey };
  }
  correct(answerKey: unknown, dto: SubmitRunDto): GameCorrection {
    const key = answerKey as QuizAnswerKey;
    const answers = dto.quizAnswers ?? [];
    const byId = new Map(answers.map((a) => [a.questionId, a.selectedIndex]));
    const total = key.order.length;
    let correctCount = 0;
    let combo = 0;
    let comboBonus = 0;
    const items = key.order.map((qid) => {
      const correctIndex = key.correct[qid];
      const selected = byId.get(qid);
      const isCorrect = selected !== undefined && selected === correctIndex;
      if (isCorrect) {
        correctCount++;
        combo++;
        comboBonus += combo * COMBO_BONUS_PER_STREAK;
      } else {
        combo = 0;
      }
      return {
        questionId: qid,
        correct: isCorrect,
        correctIndex,
        explanation: key.explanation?.[qid] ?? null,
      };
    });
    const base = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    const score = Math.min(100, base + comboBonus);
    // O nível adapta pelo acerto, sem o bônus de combo.
    return {
      score,
      acerto: base,
      feedback: { total, correctCount, comboBonus, items },
    };
  }
}
