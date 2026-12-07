import { randomUUID } from 'crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ArcadeService } from './arcade.service';
import { ArcadeSubmissionService } from './arcade-submission.service';
import { ArcadeRunStore } from './arcade-run.store';
import { ArcadeRun } from './entities/arcade-run.entity';
import {
  ArcadeGame,
  ArcadeGameType,
  spendsToken,
} from './entities/arcade-game.entity';
import { PalavraHandler, PalavraView } from './games/palavra.handler';
import { PalavraGuessResult, PalavraRunService } from './palavra-run.service';
import type { PalavraAnswer } from './games/palavra-words';
import type { ArcadeResult } from './arcade-rewards';

/**
 * Fluxo completo da Palavra Secreta (start → tentativas → recompensa) sobre o
 * ArcadeService, ArcadeSubmissionService e ArcadeRunStore reais, com SQL/Redis em memória.
 */
class FixedPalavra extends PalavraHandler {
  protected pickAnswer(): PalavraAnswer {
    return { word: 'SENHA', hint: 'Ela protege a sua conta.' };
  }
}

type Row = Record<string, unknown>;
const matches = (row: Row, where: Row) =>
  Object.entries(where).every(([k, v]) => row[k] === v);

class MemoryRepo {
  rows: Row[] = [];
  private seq = 1;
  findOneBy(where: Row) {
    return Promise.resolve(this.rows.find((r) => matches(r, where)) ?? null);
  }
  async findOneByOrFail(where: Row) {
    const row = await this.findOneBy(where);
    if (!row) throw new Error('not found');
    return row;
  }
  find() {
    return Promise.resolve([] as Row[]);
  }
  create(value: Row) {
    return { ...value };
  }
  save(value: Row) {
    if (!this.rows.includes(value)) {
      value.id ??= this.seq++;
      value.created_at ??= new Date(Date.now() + this.seq);
      value.completed ??= false;
      value.correction ??= null;
      value.submitted_at ??= null;
      this.rows.push(value);
    }
    return Promise.resolve(value);
  }
  /** Só o que openDaily usa: aluno, jogo, validade e enunciado. */
  createQueryBuilder() {
    const params: Row = {};
    const builder = {
      where: (_: string, p: Row) => (Object.assign(params, p), builder),
      andWhere: (_: string, p?: Row) => (
        Object.assign(params, p ?? {}),
        builder
      ),
      orderBy: () => builder,
      getOne: () =>
        Promise.resolve(
          this.rows
            .filter(
              (r) =>
                r.usuario_id === params.user &&
                r.slug === params.slug &&
                (r.expires_at as Date) > (params.now as Date) &&
                r.payload != null,
            )
            .at(-1) ?? null,
        ),
    };
    return builder;
  }
}

function setup(opts: { balance?: number } = {}) {
  const repos = new Map<unknown, MemoryRepo>();
  const repo = (entity: unknown) => {
    if (!repos.has(entity)) repos.set(entity, new MemoryRepo());
    return repos.get(entity)!;
  };
  const manager = { getRepository: repo };
  const source = { getRepository: repo };
  const credited: Array<{ user: number; xp: number }> = [];
  const done = new Map<string, unknown>();
  const completions = {
    updateProgress: (_user: number, action: (m: unknown) => Promise<unknown>) =>
      action(manager),
    replay: (user: number, type: string, id: number) =>
      Promise.resolve(done.get(`${user}:${type}:${id}`) ?? null),
    complete: async (
      user: number,
      type: string,
      id: number,
      action: (
        m: unknown,
        c: { createdAt: Date; seasonId: string },
      ) => Promise<{ result: unknown; xp: number }>,
    ) => {
      const key = `${user}:${type}:${id}`;
      if (done.has(key)) return done.get(key);
      const draft = await action(manager, {
        createdAt: new Date(),
        seasonId: 's1',
      });
      credited.push({ user, xp: draft.xp });
      done.set(key, draft.result);
      return draft.result;
    },
  };
  const tokenState = {
    balance: opts.balance ?? 5,
    cap: 5,
    nextRegenAt: null,
    nextRegenInSeconds: 0,
  };
  const tokens = {
    getState: jest.fn().mockResolvedValue(tokenState),
    hasRunReceipt: jest.fn().mockResolvedValue(false),
    consumeForRun: jest.fn(),
  };
  const redis = {
    del: jest.fn().mockResolvedValue(1),
    set: jest.fn().mockResolvedValue('OK'),
    getWithTtl: jest.fn().mockResolvedValue(null),
    mget: jest.fn((keys: string[]) => Promise.resolve(keys.map(() => null))),
  };
  const features = { requireGame: jest.fn().mockResolvedValue(undefined) };
  const palavra = new FixedPalavra();
  const runs = new ArcadeRunStore(
    source as never,
    redis as never,
    completions as never,
    {} as never,
    {} as never,
    {} as never,
    palavra,
  );
  const niveis = {
    dificuldade: jest.fn().mockResolvedValue(null),
    dificuldades: jest.fn().mockResolvedValue(new Map()),
    registrar: jest.fn().mockResolvedValue(undefined),
  };
  const submissions = new ArcadeSubmissionService(
    source as never,
    redis as never,
    tokens as never,
    completions as never,
    features as never,
    runs,
    niveis as never,
  );
  const game = {
    slug: 'termotech',
    title: 'Palavra Secreta',
    game_type: ArcadeGameType.PALAVRA,
    xp_base: 120,
    active: true,
  } as ArcadeGame;
  const games = { findOne: jest.fn().mockResolvedValue(game) };
  const service = new ArcadeService(
    games as never,
    redis as never,
    tokens as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    features as never,
    submissions,
    new PalavraRunService(
      runs,
      submissions,
      features as never,
      tokens as never,
      palavra,
    ),
    niveis as never,
  );
  const runRows = () => repo(ArcadeRun).rows;
  return {
    service,
    submissions,
    tokens,
    redis,
    features,
    credited,
    runRows,
    game,
    niveis,
  };
}

const view = (value: unknown) => value as PalavraView;

describe('Palavra Secreta conferida no servidor', () => {
  it('é diária e gratuita no catálogo de tipos', () => {
    expect(spendsToken(ArcadeGameType.PALAVRA)).toBe(false);
    expect(spendsToken(ArcadeGameType.QUIZ)).toBe(true);
  });

  it('start sorteia no servidor, sem ficha e sem expor a resposta', async () => {
    const { service, runRows, tokens, redis } = setup({ balance: 0 });
    const run = await service.start(7, 'termotech');
    expect(view(run.payload)).toMatchObject({
      status: 'playing',
      guesses: [],
      hintAfterWrong: 3,
    });
    // Dica só depois de 3 tentativas erradas.
    expect(view(run.payload)).not.toHaveProperty('hint');
    expect(JSON.stringify(run)).not.toContain('SENHA');
    expect(JSON.stringify(run)).not.toContain('protege');
    expect(runRows()).toHaveLength(1);
    expect(runRows()[0]).toMatchObject({
      usuario_id: 7,
      game_type: ArcadeGameType.PALAVRA,
      answer_key: { word: 'SENHA', guesses: [] },
    });
    // Vale até o fim do dia, não 30 minutos.
    const expires = (runRows()[0].expires_at as Date).getTime();
    expect(expires - Date.now()).toBeLessThanOrEqual(24 * 3600_000);
    expect(redis.set).not.toHaveBeenCalled();
    expect(tokens.consumeForRun).not.toHaveBeenCalled();
  });

  it('repetir o start no mesmo dia devolve a mesma partida com as tentativas', async () => {
    const { service, runRows } = setup();
    const first = await service.start(7, 'termotech');
    await service.guess(7, first.runId, { guess: 'DADOS', attempt: 0 });
    const again = await service.start(7, 'termotech');
    expect(again.runId).toBe(first.runId);
    expect(view(again.payload).guesses).toEqual([
      {
        word: 'DADOS',
        states: ['absent', 'present', 'absent', 'absent', 'present'],
      },
    ]);
    expect(runRows()).toHaveLength(1);
  });

  it('vitória: cores e resposta vêm do servidor e o XP segue arcade-rewards', async () => {
    const { service, credited, tokens } = setup();
    const { runId } = await service.start(7, 'termotech');
    const miss = await service.guess(7, runId, { guess: 'DADOS', attempt: 0 });
    expect(miss.result).toBeNull();
    expect(miss.payload).not.toHaveProperty('answer');
    const hit = await service.guess(7, runId, { guess: 'SENHA', attempt: 1 });
    expect(hit.payload).toMatchObject({ status: 'won', answer: 'SENHA' });
    const result = hit.result as ArcadeResult;
    // 2 tentativas = 90 pontos; 1ª partida do dia: 120 * 90% = 108 XP.
    expect(result).toMatchObject({
      score: 90,
      xpBase: 108,
      multiplier: 1,
      xpEarned: 108,
      playsToday: 1,
    });
    expect(credited).toEqual([{ user: 7, xp: 108 }]);
    expect(tokens.consumeForRun).not.toHaveBeenCalled();
  });

  it('nível adaptativo (J8): sorteio no nível do servidor, registro na conclusão e XP igual', async () => {
    const { service, credited, niveis, runRows } = setup();
    niveis.dificuldade.mockResolvedValue({
      nivel: 1,
      faixa: '6-8',
      travado: false,
    });
    niveis.registrar.mockResolvedValue({ nivel: 2, anterior: 1, subiu: true });
    const start = await service.start(7, 'termotech');
    expect(start).toMatchObject({ nivel: { nivel: 1, nome: 'Fácil' } });
    expect(view(start.payload).hintAfterWrong).toBe(1);
    expect(runRows()[0].dificuldade).toEqual({
      nivel: 1,
      faixa: '6-8',
      travado: false,
    });
    await service.guess(7, start.runId, { guess: 'DADOS', attempt: 0 });
    const hit = await service.guess(7, start.runId, {
      guess: 'SENHA',
      attempt: 1,
    });
    expect(hit.result).toMatchObject({
      score: 90,
      xpEarned: 108,
      nivel: { nivel: 2, anterior: 1, subiu: true },
    });
    expect(credited).toEqual([{ user: 7, xp: 108 }]);
    expect(niveis.registrar).toHaveBeenCalledTimes(1);
    expect(niveis.registrar).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ run_id: start.runId }),
      90,
    );
    // Reenvio devolve o resultado gravado sem registrar a partida outra vez.
    await service.submit(7, start.runId, {});
    expect(niveis.registrar).toHaveBeenCalledTimes(1);
  });

  it('derrota revela a resposta e não rende XP', async () => {
    const { service, credited } = setup();
    const { runId } = await service.start(7, 'termotech');
    const words = ['DADOS', 'NUVEM', 'PIXEL', 'MOUSE', 'JOGOS', 'VIRUS'];
    let last: PalavraGuessResult | undefined;
    for (const [attempt, guess] of words.entries())
      last = await service.guess(7, runId, { guess, attempt });
    expect(last!.payload).toMatchObject({ status: 'lost', answer: 'SENHA' });
    expect(last!.result).toMatchObject({ score: 0, xpEarned: 0 });
    expect(credited).toEqual([{ user: 7, xp: 0 }]);
  });

  describe('trapaças', () => {
    it('submeter vitória sem jogar é recusado e não credita XP', async () => {
      const { service, credited, runRows } = setup();
      const { runId } = await service.start(7, 'termotech');
      await expect(
        service.submit(7, runId, {
          quizAnswers: [{ questionId: 1, selectedIndex: 0 }],
        }),
      ).rejects.toThrow('Partida ainda em andamento.');
      expect(credited).toEqual([]);
      expect(runRows()[0]).toMatchObject({
        correction: null,
        submitted_at: null,
        completed: false,
      });
    });

    it('palavra inválida não conta tentativa nem chega ao gabarito', async () => {
      const { service, runRows } = setup();
      const { runId } = await service.start(7, 'termotech');
      await expect(
        service.guess(7, runId, { guess: 'ZZZZZ', attempt: 0 }),
      ).rejects.toThrow('Palavra não encontrada em português ou inglês.');
      expect(
        (runRows()[0].answer_key as { guesses: string[] }).guesses,
      ).toEqual([]);
    });

    it('tentativa extra depois do fim é recusada e não muda o resultado', async () => {
      const { service, credited } = setup();
      const { runId } = await service.start(7, 'termotech');
      await service.guess(7, runId, { guess: 'SENHA', attempt: 0 });
      await expect(
        service.guess(7, runId, { guess: 'DADOS', attempt: 1 }),
      ).rejects.toThrow('Partida encerrada.');
      expect(credited).toEqual([{ user: 7, xp: 120 }]);
    });

    it('reenviar a última tentativa é idempotente: mesmo resultado, XP uma vez', async () => {
      const { service, credited } = setup();
      const { runId } = await service.start(7, 'termotech');
      const first = await service.guess(7, runId, {
        guess: 'SENHA',
        attempt: 0,
      });
      const retry = await service.guess(7, runId, {
        guess: 'SENHA',
        attempt: 0,
      });
      expect(retry.result).toEqual(first.result);
      expect(credited).toHaveLength(1);
    });

    it('reuso de run: submit repetido devolve o mesmo resultado e o start do dia não sorteia outra', async () => {
      const { service, credited, runRows } = setup();
      const { runId } = await service.start(7, 'termotech');
      const won = await service.guess(7, runId, {
        guess: 'SENHA',
        attempt: 0,
      });
      const replay = await service.submit(7, runId, {});
      expect(replay).toEqual(won.result);
      const again = await service.start(7, 'termotech');
      expect(again.runId).toBe(runId);
      expect(view(again.payload)).toMatchObject({
        status: 'won',
        answer: 'SENHA',
      });
      expect(runRows()).toHaveLength(1);
      expect(runRows()[0]).toMatchObject({
        completed: true,
        answer_key: null,
      });
      expect(credited).toHaveLength(1);
    });

    it('run de outro usuário é inválida para tentar e para submeter', async () => {
      const { service, runRows } = setup();
      const { runId } = await service.start(7, 'termotech');
      await expect(
        service.guess(8, runId, { guess: 'SENHA', attempt: 0 }),
      ).rejects.toThrow(BadRequestException);
      await expect(service.submit(8, runId, {})).rejects.toThrow(
        BadRequestException,
      );
      expect(
        (runRows()[0].answer_key as { guesses: string[] }).guesses,
      ).toEqual([]);
    });

    it('run de outro jogo não aceita tentativa', async () => {
      const { service, runRows } = setup();
      const runId = randomUUID();
      runRows().push({
        id: 99,
        run_id: runId,
        usuario_id: 7,
        slug: 'quiz-relampago',
        game_type: ArcadeGameType.QUIZ,
        answer_key: { correct: {}, order: [] },
        completed: false,
        correction: null,
        expires_at: new Date(Date.now() + 60_000),
      });
      await expect(
        service.guess(7, runId, { guess: 'SENHA', attempt: 0 }),
      ).rejects.toThrow('Partida inválida.');
    });

    it('identificador de partida malformado é recusado', async () => {
      const { service } = setup();
      await expect(
        service.guess(7, 'nao-e-uuid', { guess: 'SENHA', attempt: 0 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('jogo desabilitado na empresa não aceita tentativa', async () => {
      const { service, features } = setup();
      const { runId } = await service.start(7, 'termotech');
      features.requireGame.mockRejectedValue(new NotFoundException());
      await expect(
        service.guess(7, runId, { guess: 'SENHA', attempt: 0 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('partida de ontem não aceita tentativa', async () => {
      const { service, runRows } = setup();
      const { runId } = await service.start(7, 'termotech');
      runRows()[0].expires_at = new Date(Date.now() - 1000);
      await expect(
        service.guess(7, runId, { guess: 'SENHA', attempt: 0 }),
      ).rejects.toThrow('Partida expirada.');
    });
  });

  it('falha na recompensa não perde a partida: o próximo start conclui', async () => {
    const { service, submissions, credited } = setup();
    const { runId } = await service.start(7, 'termotech');
    const submit = jest
      .spyOn(submissions, 'submit')
      .mockRejectedValueOnce(new Error('Redis fora'));
    const won = await service.guess(7, runId, { guess: 'SENHA', attempt: 0 });
    expect(won.payload).toMatchObject({ status: 'won', answer: 'SENHA' });
    expect(won.result).toBeNull();
    expect(credited).toEqual([]);
    submit.mockRestore();
    await service.start(7, 'termotech');
    expect(credited).toEqual([{ user: 7, xp: 120 }]);
  });
});
