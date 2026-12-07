import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ArcadeService } from './arcade.service';
import { ArcadeGameType } from './entities/arcade-game.entity';
import { resolveCompanyParameters } from '../config/features';
import type { GameRun } from './games/game-handler';

describe('ArcadeService — catálogo e início durável', () => {
  const setup = () => {
    const game = {
      slug: 'quiz-relampago',
      title: 'Quiz Fixture',
      game_type: ArcadeGameType.QUIZ,
      xp_base: 100,
      active: true,
    };
    const games = {
      findOne: jest.fn().mockResolvedValue(game),
      find: jest.fn().mockResolvedValue([game]),
    };
    const redis = { set: jest.fn().mockResolvedValue(undefined) };
    const tokens = {
      getState: jest.fn().mockResolvedValue({
        balance: 5,
        cap: 5,
        nextRegenAt: null,
        nextRegenInSeconds: 0,
      }),
    };
    const handler = {
      buildRun: jest.fn().mockResolvedValue({
        payload: { questions: [] },
        answerKey: { correct: {}, order: [] },
      }),
    };
    const features = {
      forUser: jest.fn().mockResolvedValue(resolveCompanyParameters()),
      requireGame: jest.fn().mockResolvedValue(undefined),
    };
    const submissions = {
      // Sem partida aberta: sorteia e grava (a trava por aluno fica no ArcadeRunStore).
      openOrCreate: jest.fn(
        async (
          _user: number,
          _game: unknown,
          build: () => Promise<GameRun>,
          dificuldade: unknown = null,
        ) => {
          const run = await build();
          return {
            runId: 'nova-1',
            payload: run.payload,
            answerKey: run.answerKey,
            dificuldade,
          };
        },
      ),
      submit: jest.fn(),
    };
    const niveis = {
      dificuldades: jest.fn((_user: number, slugs: string[]) =>
        Promise.resolve(
          new Map(
            slugs.map((slug) => [
              slug,
              { nivel: 2, faixa: '9-10', travado: false },
            ]),
          ),
        ),
      ),
      dificuldade: jest.fn().mockResolvedValue({
        nivel: 2,
        faixa: '9-10',
        travado: false,
      }),
    };
    const service = new ArcadeService(
      games as never,
      redis as never,
      tokens as never,
      handler as never,
      handler as never,
      handler as never,
      {} as never,
      features as never,
      submissions as never,
      handler as never,
      niveis as never,
    );
    return {
      service,
      games,
      redis,
      tokens,
      handler,
      features,
      submissions,
      game,
      niveis,
    };
  };

  it('respeita os jogos habilitados da empresa no catálogo', async () => {
    const { service, games, features, game } = setup();
    features.forUser.mockResolvedValue(
      resolveCompanyParameters({ enabledGames: ['quiz-relampago'] }),
    );
    games.find.mockResolvedValue([game, { ...game, slug: 'termotech' }]);
    expect((await service.listGames(1)).map((value) => value.slug)).toEqual([
      'quiz-relampago',
    ]);
  });
  it('expõe roundSize do handler de cada tipo e omite em client_only', async () => {
    const { service, games, features, game } = setup();
    const svc = service as unknown as {
      quizHandler: { roundSize: number };
      phishingHandler: { roundSize: number };
      dataClassifyHandler: { roundSize: number };
    };
    svc.quizHandler = { roundSize: 8 };
    svc.phishingHandler = { roundSize: 5 };
    svc.dataClassifyHandler = { roundSize: 6 };
    features.forUser.mockResolvedValue(
      resolveCompanyParameters({
        enabledGames: [
          'quiz-relampago',
          'caca-phishing',
          'classificacao-dados',
          'termotech',
        ],
      }),
    );
    games.find.mockResolvedValue([
      game,
      {
        ...game,
        slug: 'caca-phishing',
        game_type: ArcadeGameType.PHISHING,
      },
      {
        ...game,
        slug: 'classificacao-dados',
        game_type: ArcadeGameType.DATA_CLASSIFY,
      },
      { ...game, slug: 'termotech', game_type: ArcadeGameType.CLIENT_ONLY },
    ]);
    const list = await service.listGames(1);
    const sizes = Object.fromEntries(list.map((g) => [g.slug, g.roundSize]));
    expect(sizes).toEqual({
      'quiz-relampago': 8,
      'caca-phishing': 5,
      'classificacao-dados': 6,
      termotech: undefined,
    });
    expect(list).toHaveLength(4);
  });
  it('recusa jogo desabilitado antes de criar uma partida', async () => {
    const { service, features, submissions } = setup();
    features.requireGame.mockRejectedValue(new NotFoundException());
    await expect(service.start(1, 'quiz-relampago')).rejects.toThrow(
      NotFoundException,
    );
    expect(submissions.openOrCreate).not.toHaveBeenCalled();
  });
  it('recusa jogo inexistente ou inativo', async () => {
    const { service, games } = setup();
    games.findOne.mockResolvedValue(null);
    await expect(service.start(1, 'ausente')).rejects.toThrow(
      NotFoundException,
    );
  });
  it('jogo local não usa economia de fichas', async () => {
    const { service, games, game, submissions } = setup();
    games.findOne.mockResolvedValue({
      ...game,
      game_type: ArcadeGameType.CLIENT_ONLY,
    });
    await expect(service.start(1, 'termotech')).rejects.toThrow(
      BadRequestException,
    );
    expect(submissions.openOrCreate).not.toHaveBeenCalled();
  });
  it('não cria partida quando não há fichas', async () => {
    const { service, tokens, handler } = setup();
    tokens.getState.mockResolvedValue({
      balance: 0,
      cap: 5,
      nextRegenAt: null,
      nextRegenInSeconds: 10,
    });
    await expect(service.start(1, 'quiz-relampago')).rejects.toThrow(
      ForbiddenException,
    );
    expect(handler.buildRun).not.toHaveBeenCalled();
  });
  it('só retorna a partida depois de persistir a chave de correção no servidor', async () => {
    const { service, submissions, game } = setup();
    const result = await service.start(7, 'quiz-relampago');
    expect(submissions.openOrCreate).toHaveBeenCalledWith(
      7,
      game,
      expect.any(Function),
      { nivel: 2, faixa: '9-10', travado: false },
    );
    expect(result.runId).toBe('nova-1');
    expect(result.payload).toEqual({ questions: [] });
    expect(result).not.toHaveProperty('answerKey');
  });
  it('start com partida aberta devolve a mesma partida', async () => {
    const { service, submissions, handler } = setup();
    submissions.openOrCreate.mockResolvedValueOnce({
      runId: 'aberta-1',
      payload: { questions: [{ id: 3 }] },
    } as never);
    const result = await service.start(7, 'quiz-relampago');
    expect(result).toMatchObject({
      runId: 'aberta-1',
      payload: { questions: [{ id: 3 }] },
    });
    expect(handler.buildRun).not.toHaveBeenCalled();
  });
  it('falha no cache não perde uma partida já persistida', async () => {
    const { service, redis } = setup();
    redis.set.mockRejectedValue(new Error('fixture Redis unavailable'));
    await expect(service.start(7, 'quiz-relampago')).resolves.toHaveProperty(
      'runId',
    );
  });
  it('não anuncia partida quando a persistência SQL falha', async () => {
    const { service, redis, submissions } = setup();
    submissions.openOrCreate.mockRejectedValue(
      new Error('fixture SQL unavailable'),
    );
    await expect(service.start(7, 'quiz-relampago')).rejects.toThrow(
      'fixture SQL unavailable',
    );
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('nível da partida vem do servidor (J8): sorteia e devolve o nível do aluno', async () => {
    const { service, handler, niveis, submissions, game } = setup();
    niveis.dificuldade.mockResolvedValue({
      nivel: 1,
      faixa: '6-8',
      travado: false,
    });
    const result = await service.start(7, 'quiz-relampago');
    expect(niveis.dificuldade).toHaveBeenCalledWith(7, 'quiz-relampago');
    expect(handler.buildRun).toHaveBeenCalledWith(7, {
      nivel: 1,
      faixa: '6-8',
      travado: false,
    });
    expect(submissions.openOrCreate).toHaveBeenCalledWith(
      7,
      game,
      expect.any(Function),
      { nivel: 1, faixa: '6-8', travado: false },
    );
    expect(result).toMatchObject({ nivel: { nivel: 1, nome: 'Fácil' } });
  });
  it('partida aberta mantém o nível com que foi sorteada', async () => {
    const { service, submissions } = setup();
    submissions.openOrCreate.mockResolvedValueOnce({
      runId: 'aberta-1',
      payload: { questions: [] },
      dificuldade: { nivel: 3, faixa: '9-10', travado: true },
    } as never);
    expect(await service.start(7, 'quiz-relampago')).toMatchObject({
      nivel: { nivel: 3, nome: 'Difícil' },
    });
  });
  it('catálogo mostra o nível e o tamanho da rodada no nível de cada jogo', async () => {
    const { service, games, game, niveis } = setup();
    (service as unknown as { quizHandler: unknown }).quizHandler = {
      roundSize: 8,
      roundSizeFor: (d: { nivel: number }) => (d.nivel === 1 ? 6 : 8),
      roundSecondsFor: () => 90,
    };
    niveis.dificuldades.mockResolvedValue(
      new Map([
        ['quiz-relampago', { nivel: 1, faixa: '9-10', travado: false }],
      ]),
    );
    games.find.mockResolvedValue([
      game,
      { ...game, slug: 'jogo-antigo', game_type: ArcadeGameType.CLIENT_ONLY },
    ]);
    const lista = await service.listGames(7);
    expect(lista[0]).toMatchObject({
      slug: 'quiz-relampago',
      roundSize: 6,
      roundSeconds: 90,
      nivel: { nivel: 1, nome: 'Fácil' },
    });
    expect(niveis.dificuldades).toHaveBeenCalledWith(7, ['quiz-relampago']);
  });
});
