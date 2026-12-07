import {
  QuizRelampagoHandler,
  parametrosQuiz,
  reduzirAlternativas,
} from './quiz-relampago.handler';
import { Question } from '../../question/question.entity';
import { Repository } from 'typeorm';
class TestQuizHandler extends QuizRelampagoHandler {
  // Os casos de correção usam rodadas curtas; o tamanho mínimo tem teste próprio.
  roundSize = 0;
  public fixture: Question[] = [];
  protected pickQuestions(): Promise<Question[]> {
    return Promise.resolve(this.fixture);
  }
}
function makeQuestion(id: number, correctIndex: number): Question {
  return {
    id,
    text: `Pergunta ${id}`,
    options: ['a', 'b', 'c', 'd'],
    correct_index: correctIndex,
    challenge_id: 0,
    explanation: '',
    order: 0,
  } as Question;
}
describe('QuizRelampagoHandler', () => {
  let handler: TestQuizHandler;
  beforeEach(() => {
    handler = new TestQuizHandler({} as Repository<Question>);
  });
  it('nao expoe correct_index no payload da partida', async () => {
    handler.fixture = [makeQuestion(1, 2), makeQuestion(2, 0)];
    const run = await handler.buildRun(7);
    const payload = run.payload as {
      questions: Array<{ id: number; text: string; options: string[] }>;
    };
    for (const q of payload.questions) {
      expect(q).not.toHaveProperty('correct_index');
      expect(q).not.toHaveProperty('correctIndex');
    }
  });
  it('adapta pergunta legada preservando ordem das alternativas e resposta correta', async () => {
    const legacy = makeQuestion(40, 1);
    legacy.text = 'O que MFA adiciona a autenticacao?';
    legacy.options = [
      'Mais senhas',
      'Uma camada extra de verificacao',
      'Menos seguranca',
      'Nada',
    ];
    const custom = makeQuestion(41, 2);
    custom.text = 'Como proteger seu desenho?';
    const customizedLegacy = makeQuestion(42, 0);
    customizedLegacy.text = legacy.text;
    customizedLegacy.options = [...legacy.options];
    handler.fixture = [legacy, custom, customizedLegacy];

    const run = await handler.buildRun(7);
    const payload = run.payload as {
      questions: Array<{ id: number; text: string; options: string[] }>;
    };
    expect(payload.questions[0]).toEqual({
      id: 40,
      text: 'O que ajuda a proteger uma conta além da senha?',
      options: [
        'Mais senhas',
        'Uma etapa extra de confirmação',
        'Menos segurança',
        'Nada',
      ],
    });
    expect(payload.questions[0]).not.toHaveProperty('correct_index');
    expect(payload.questions[1].text).toBe(custom.text);
    expect(payload.questions[2].text).toBe(legacy.text);
    expect(payload.questions[2].options).toEqual(legacy.options);

    const result = handler.correct(run.answerKey, {
      quizAnswers: [{ questionId: 40, selectedIndex: 1 }],
    });
    const feedback = result.feedback as {
      items: Array<{
        questionId: number;
        correct: boolean;
        correctIndex: number;
      }>;
    };
    expect(feedback.items[0]).toMatchObject({
      questionId: 40,
      correct: true,
      correctIndex: 1,
    });
  });
  it('devolve a explicação de cada pergunta só na correção, não no payload', async () => {
    const q = makeQuestion(1, 1);
    q.explanation = 'Senhas longas são mais fortes.';
    handler.fixture = [q, makeQuestion(2, 0)];
    const run = await handler.buildRun(7);
    expect(JSON.stringify(run.payload)).not.toContain('Senhas longas');
    const { feedback } = handler.correct(run.answerKey, { quizAnswers: [] });
    const items = (feedback as { items: Array<{ explanation: string | null }> })
      .items;
    expect(items[0].explanation).toBe('Senhas longas são mais fortes.');
    expect(items[1].explanation).toBeNull();
  });
  it('todas corretas resultam em score 100 (com combo limitado a 100)', async () => {
    handler.fixture = [makeQuestion(1, 1), makeQuestion(2, 2)];
    const run = await handler.buildRun(7);
    const result = handler.correct(run.answerKey, {
      quizAnswers: [
        { questionId: 1, selectedIndex: 1 },
        { questionId: 2, selectedIndex: 2 },
      ],
    });
    expect(result.score).toBe(100);
  });
  it('conta acertos parciais e trata nao respondida como erro', async () => {
    handler.fixture = [
      makeQuestion(1, 1),
      makeQuestion(2, 2),
      makeQuestion(3, 3),
      makeQuestion(4, 0),
    ];
    const run = await handler.buildRun(7);
    const result = handler.correct(run.answerKey, {
      quizAnswers: [
        { questionId: 1, selectedIndex: 1 },
        { questionId: 2, selectedIndex: 0 },
        { questionId: 4, selectedIndex: 0 },
      ],
    });
    const fb = result.feedback as {
      correctCount: number;
      total: number;
    };
    expect(fb.correctCount).toBe(2);
    expect(fb.total).toBe(4);
    expect(result.score).toBeGreaterThan(0);
  });
  it('pergunta respondida que nao existe na run e ignorada (nao pontua)', async () => {
    handler.fixture = [makeQuestion(1, 1)];
    const run = await handler.buildRun(7);
    const result = handler.correct(run.answerKey, {
      quizAnswers: [{ questionId: 999, selectedIndex: 1 }],
    });
    const fb = result.feedback as {
      correctCount: number;
    };
    expect(fb.correctCount).toBe(0);
    expect(result.score).toBe(0);
  });
});

describe('QuizRelampagoHandler — sorteio só de desafios concluídos (M2)', () => {
  interface FakeBuilder {
    innerJoin: jest.Mock<FakeBuilder>;
    orderBy: jest.Mock<FakeBuilder>;
    limit: jest.Mock<FakeBuilder>;
    getMany: jest.Mock<Promise<Question[]>>;
  }
  function queryBuilder(rows: Question[]): FakeBuilder {
    const builder = {} as FakeBuilder;
    builder.innerJoin = jest.fn(() => builder);
    builder.orderBy = jest.fn(() => builder);
    builder.limit = jest.fn(() => builder);
    builder.getMany = jest.fn(() => Promise.resolve(rows));
    return builder;
  }

  it('não sorteia pergunta de desafio não concluído', async () => {
    const rows = Array.from({ length: 8 }, (_, i) => makeQuestion(i + 1, 0));
    const builder = queryBuilder(rows);
    const handler = new QuizRelampagoHandler({
      createQueryBuilder: () => builder,
    } as unknown as Repository<Question>);
    await handler.buildRun(42);
    expect(builder.innerJoin).toHaveBeenCalledWith(
      expect.anything(),
      'uc',
      expect.stringContaining('uc.completed = :completed'),
      { usuarioId: 42, completed: true },
    );
  });

  it('pool insuficiente responde 409 pedindo mais desafios', async () => {
    const handler = new QuizRelampagoHandler({
      createQueryBuilder: () => queryBuilder([makeQuestion(1, 0)]),
    } as unknown as Repository<Question>);
    await expect(handler.buildRun(42)).rejects.toMatchObject({
      status: 409,
      message: 'Conclua mais desafios diários para liberar o Quiz Relâmpago.',
    });
  });
});

describe('QuizRelampagoHandler — parâmetros por nível (J8)', () => {
  const d = (nivel: 1 | 2 | 3, faixa: '6-8' | '9-10' = '9-10') => ({
    nivel,
    faixa,
    travado: false,
  });

  it('médio de 9 a 10 anos é o jogo de antes; fácil e 6 a 8 têm menos e mais tempo', () => {
    expect(parametrosQuiz(d(2))).toMatchObject({
      perguntas: 8,
      alternativas: null,
      segundos: 60,
      preferir: [],
    });
    expect(parametrosQuiz(d(1))).toMatchObject({
      perguntas: 6,
      alternativas: 3,
      segundos: 90,
    });
    expect(parametrosQuiz(d(3))).toMatchObject({
      perguntas: 8,
      segundos: 45,
      preferir: ['avancado', 'intermediario'],
    });
    const pequeno = parametrosQuiz(d(1, '6-8'));
    expect(pequeno).toMatchObject({ alternativas: 3, textoCurto: true });
    expect(pequeno.perguntas).toBeLessThan(parametrosQuiz(d(1)).perguntas);
    expect(pequeno.segundos).toBeGreaterThan(parametrosQuiz(d(1)).segundos);
    // 6 a 8 no "Difícil" (trava acima do teto) cai no mesmo jogo do Médio.
    expect(parametrosQuiz(d(3, '6-8'))).toEqual(parametrosQuiz(d(2, '6-8')));
  });

  it('tira distratores e remapeia a resposta certa', () => {
    const sorteios = [0, 0];
    const reduzida = reduzirAlternativas(
      ['a', 'b', 'c', 'd'],
      2,
      3,
      () => sorteios.shift() ?? 0,
    );
    expect(reduzida).toEqual({ options: ['b', 'c', 'd'], correctIndex: 1 });
    expect(reduzirAlternativas(['a', 'b'], 1, 3)).toEqual({
      options: ['a', 'b'],
      correctIndex: 1,
    });
    for (let i = 0; i < 50; i++) {
      const r = reduzirAlternativas(['a', 'b', 'c', 'd'], 3, 3);
      expect(r.options).toHaveLength(3);
      expect(r.options[r.correctIndex]).toBe('d');
    }
  });

  it('rodada no nível: tamanho, alternativas, tempo e correção coerentes', async () => {
    const handler = new TestQuizHandler({} as Repository<Question>);
    handler.fixture = Array.from({ length: 6 }, (_, i) =>
      makeQuestion(i + 1, 3),
    );
    const run = await handler.buildRun(7, d(1));
    const payload = run.payload as {
      questions: Array<{ id: number; options: string[] }>;
      tempoSegundos: number;
    };
    expect(payload.tempoSegundos).toBe(90);
    expect(payload.questions.every((q) => q.options.length === 3)).toBe(true);
    // A resposta certa ('d') continua lá e é a que pontua.
    const respostas = payload.questions.map((q) => ({
      questionId: q.id,
      selectedIndex: q.options.indexOf('d'),
    }));
    const result = handler.correct(run.answerKey, { quizAnswers: respostas });
    expect(result.acerto).toBe(100);
  });

  it('nível exige só o tamanho da rodada dele no pool', async () => {
    const handler = new TestQuizHandler({} as Repository<Question>);
    handler.fixture = Array.from({ length: 5 }, (_, i) =>
      makeQuestion(i + 1, 0),
    );
    await expect(handler.buildRun(7, d(1, '6-8'))).resolves.toBeDefined();
    await expect(handler.buildRun(7, d(1))).rejects.toMatchObject({
      status: 409,
    });
  });

  it('acerto ignora o bônus de combo', () => {
    const handler = new TestQuizHandler({} as Repository<Question>);
    const result = handler.correct(
      { correct: { 1: 0, 2: 0, 3: 0, 4: 0 }, order: [1, 2, 3, 4] },
      {
        quizAnswers: [
          { questionId: 1, selectedIndex: 0 },
          { questionId: 2, selectedIndex: 0 },
          { questionId: 3, selectedIndex: 0 },
          { questionId: 4, selectedIndex: 1 },
        ],
      },
    );
    expect(result.acerto).toBe(75);
    expect(result.score).toBeGreaterThan(75);
  });

  it('preferência de nível ordena o sorteio sem liberar desafio não concluído', async () => {
    const builder: Record<string, jest.Mock> = {};
    for (const m of ['innerJoin', 'orderBy', 'addOrderBy', 'limit'])
      builder[m] = jest.fn(() => builder);
    builder.getMany = jest.fn(() =>
      Promise.resolve(
        Array.from({ length: 5 }, (_, i) => makeQuestion(i + 1, 0)),
      ),
    );
    const handler = new QuizRelampagoHandler({
      createQueryBuilder: () => builder,
    } as unknown as Repository<Question>);
    await handler.buildRun(42, d(1, '6-8'));
    expect(builder.innerJoin).toHaveBeenCalledWith(
      expect.anything(),
      'uc',
      expect.stringContaining('uc.completed = :completed'),
      { usuarioId: 42, completed: true },
    );
    expect(builder.orderBy).toHaveBeenCalledWith(
      "CASE WHEN c.difficulty IN ('iniciante') THEN 0 ELSE 1 END",
      'ASC',
    );
    expect(builder.addOrderBy).toHaveBeenCalledWith(
      expect.stringContaining('CHAR_LENGTH(q.text)'),
      'ASC',
    );
    expect(builder.addOrderBy).toHaveBeenLastCalledWith('RAND()');
    expect(builder.limit).toHaveBeenCalledWith(5);
  });
});
