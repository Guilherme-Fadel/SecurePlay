import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { RedisService } from '../redis/redis.service';
import { ActivityCompletionService } from '../common/gamification/activity-completion.service';
import { ArcadeRun } from './entities/arcade-run.entity';
import { ArcadeGame, ArcadeGameType } from './entities/arcade-game.entity';
import { QuizRelampagoHandler } from './games/quiz-relampago.handler';
import { PhishingHandler } from './games/phishing.handler';
import { DataClassifyHandler } from './games/data-classify.handler';
import { PalavraHandler, PalavraView } from './games/palavra.handler';
import { endOfDay } from '../common/utils/date.utils';
import { GameHandler, GameRun } from './games/game-handler';
import { SubmitRunDto } from './dto/arcade.dto';
import type { DificuldadePartida } from './nivel/nivel-regras';

/** Partida entregue no start; `answerKey` só existe quando a partida acabou de ser criada. */
export interface OpenedRun {
  runId: string;
  payload: unknown;
  answerKey?: unknown;
  /** Nível com que a partida foi sorteada (a aberta mantém o dela). */
  dificuldade: DificuldadePartida | null;
}

/** Partida diária da Palavra Secreta, aberta ou já terminada. */
export interface DailyRun {
  runId: string;
  payload: PalavraView;
  /** Terminou no tabuleiro, mas a recompensa ainda não foi confirmada. */
  awaitingResult: boolean;
  dificuldade: DificuldadePartida | null;
}

export interface PalavraGuessOutcome {
  payload: PalavraView;
  finished: boolean;
}

@Injectable()
export class ArcadeRunStore {
  constructor(
    @Inject('DATA_SOURCE') private readonly source: DataSource,
    private readonly redis: RedisService,
    private readonly completions: ActivityCompletionService,
    private readonly quiz: QuizRelampagoHandler,
    private readonly phishing: PhishingHandler,
    private readonly classify: DataClassifyHandler,
    private readonly palavra: PalavraHandler,
  ) {}
  /**
   * Devolve a partida aberta do mesmo jogo (não enviada e não expirada) ou grava a sorteada,
   * serializado pela trava do aluno: starts simultâneos não abrem partidas extras (M2).
   * O sorteio (`build`) roda ANTES da transação: ele consulta pelo pool e, dentro da trava,
   * pediria uma segunda conexão com a primeira já retida, esgotando o pool sob concorrência.
   */
  async openOrCreate(
    user: number,
    game: ArcadeGame,
    build: () => Promise<GameRun>,
    dificuldade: DificuldadePartida | null = null,
  ): Promise<OpenedRun> {
    const run = await build();
    return this.completions.updateProgress(user, async (manager) => {
      const repository = manager.getRepository(ArcadeRun);
      const open = await repository
        .createQueryBuilder('run')
        .where('run.usuario_id = :user', { user })
        .andWhere('run.slug = :slug', { slug: game.slug })
        .andWhere('run.submitted_at IS NULL')
        .andWhere('run.completed = :completed', { completed: false })
        .andWhere('run.expires_at > :now', { now: new Date() })
        .andWhere('run.payload IS NOT NULL')
        .orderBy('run.created_at', 'DESC')
        .getOne();
      // Já existe partida aberta: a rodada sorteada é descartada.
      if (open)
        return {
          runId: open.run_id,
          payload: open.payload,
          dificuldade: open.dificuldade ?? null,
        };
      const runId = randomUUID();
      await repository.save({
        run_id: runId,
        usuario_id: user,
        slug: game.slug,
        game_type: game.game_type,
        xp_base: game.xp_base,
        answer_key: run.answerKey,
        payload: run.payload,
        dificuldade,
        expires_at: new Date(Date.now() + 30 * 60_000),
      });
      return {
        runId,
        payload: run.payload,
        answerKey: run.answerKey,
        dificuldade,
      };
    });
  }

  /**
   * Palavra Secreta: uma partida por aluno e dia (São Paulo), válida até a meia-noite.
   * Devolve a do dia em qualquer estado (aberta, terminada ou concluída) para o aluno
   * retomar de onde parou; só sorteia quando ainda não existe partida hoje.
   */
  async openDaily(
    user: number,
    game: ArcadeGame,
    build: () => Promise<GameRun>,
    dificuldade: DificuldadePartida | null = null,
  ): Promise<DailyRun> {
    const run = await build();
    return this.completions.updateProgress(user, async (manager) => {
      const repository = manager.getRepository(ArcadeRun);
      const today = await repository
        .createQueryBuilder('run')
        .where('run.usuario_id = :user', { user })
        .andWhere('run.slug = :slug', { slug: game.slug })
        .andWhere('run.expires_at > :now', { now: new Date() })
        .andWhere('run.payload IS NOT NULL')
        .orderBy('run.created_at', 'DESC')
        .getOne();
      if (today)
        return {
          runId: today.run_id,
          payload: today.payload as PalavraView,
          awaitingResult:
            !today.completed &&
            (today.payload as PalavraView).status !== 'playing',
          dificuldade: today.dificuldade ?? null,
        };
      const runId = randomUUID();
      await repository.save({
        run_id: runId,
        usuario_id: user,
        slug: game.slug,
        game_type: game.game_type,
        xp_base: game.xp_base,
        answer_key: run.answerKey,
        payload: run.payload,
        dificuldade,
        expires_at: endOfDay(),
      });
      return {
        runId,
        payload: run.payload as PalavraView,
        awaitingResult: false,
        dificuldade,
      };
    });
  }

  /**
   * Grava uma tentativa da Palavra Secreta sob a trava do aluno. Na última tentativa a
   * correção é gravada na mesma transação, pronta para a recompensa.
   */
  async palavraGuess(
    user: number,
    runId: string,
    guess: string,
    attempt: number,
  ): Promise<PalavraGuessOutcome> {
    if (!isUUID(runId, '4')) throw new BadRequestException('Partida inválida.');
    return this.completions.updateProgress(user, async (manager) => {
      const repository = manager.getRepository(ArcadeRun);
      const current = await repository.findOneBy({
        run_id: runId,
        usuario_id: user,
      });
      if (current?.game_type !== ArcadeGameType.PALAVRA)
        throw new BadRequestException('Partida inválida.');
      if (current.completed || current.correction)
        return {
          payload: this.palavra.replayFinished(current.payload, guess, attempt),
          finished: true,
        };
      if (current.expires_at.getTime() <= Date.now())
        throw new BadRequestException('Partida expirada.');
      const played = this.palavra.play(current.answer_key, guess, attempt);
      const finished = played.view.status !== 'playing';
      if (!played.replay) {
        current.answer_key = played.answerKey;
        current.payload = played.view;
        // Última tentativa: a correção é gravada junto, pronta para a recompensa.
        current.correction = finished
          ? this.palavra.correct(played.answerKey)
          : null;
        current.submitted_at = finished ? new Date() : null;
        await repository.save(current);
      }
      return { payload: played.view, finished };
    });
  }

  private handler(type: ArcadeGameType): GameHandler {
    if (type === ArcadeGameType.QUIZ) return this.quiz;
    if (type === ArcadeGameType.PHISHING) return this.phishing;
    if (type === ArcadeGameType.DATA_CLASSIFY) return this.classify;
    if (type === ArcadeGameType.PALAVRA) return this.palavra;
    throw new BadRequestException('Jogo ainda não disponível.');
  }

  async resolve(user: number, runId: string): Promise<ArcadeRun> {
    if (!isUUID(runId, '4')) throw new BadRequestException('Partida inválida.');
    const found = await this.source
      .getRepository(ArcadeRun)
      .findOneBy({ run_id: runId, usuario_id: user });
    if (found) return found;
    return this.completions.updateProgress(user, async (manager) => {
      const repository = manager.getRepository(ArcadeRun);
      const existing = await repository.findOneBy({
        run_id: runId,
        usuario_id: user,
      });
      if (existing) return existing;
      const now = Date.now();
      const cached = await this.redis.getWithTtl(`arcade-run:${user}:${runId}`);
      if (!cached || cached.ttlMs <= 0 || cached.ttlMs > 30 * 60_000)
        throw new BadRequestException('Partida inválida ou expirada.');
      let decoded: unknown;
      try {
        decoded = JSON.parse(cached.value);
      } catch {
        throw new BadRequestException('Partida inválida.');
      }
      if (!decoded || typeof decoded !== 'object')
        throw new BadRequestException('Partida inválida.');
      const stored = decoded as {
        usuario_id?: number;
        slug?: string;
        game_type?: ArcadeGameType;
        xp_base?: number;
        answerKey?: unknown;
      };
      if (
        stored.usuario_id !== user ||
        typeof stored.slug !== 'string' ||
        !stored.game_type ||
        !Object.values(ArcadeGameType).includes(stored.game_type) ||
        !Number.isInteger(stored.xp_base) ||
        (stored.xp_base ?? -1) < 0 ||
        stored.answerKey == null
      ) {
        throw new BadRequestException('Partida inválida.');
      }
      return repository.save(
        repository.create({
          run_id: runId,
          usuario_id: user,
          slug: stored.slug,
          game_type: stored.game_type,
          xp_base: stored.xp_base,
          answer_key: stored.answerKey,
          expires_at: new Date(now + cached.ttlMs),
        }),
      );
    });
  }

  async reserve(run: ArcadeRun, dto: SubmitRunDto): Promise<boolean> {
    let initialDebit = false;
    if (!run.correction && !run.completed) {
      await this.completions.updateProgress(run.usuario_id, async (manager) => {
        const repository = manager.getRepository(ArcadeRun);
        const current = await repository.findOneByOrFail({
          id: run.id,
          usuario_id: run.usuario_id,
        });
        if (current.correction || current.completed) return;
        if (current.expires_at.getTime() <= Date.now())
          throw new BadRequestException('Partida expirada.');
        const correction = this.handler(current.game_type).correct(
          current.answer_key,
          dto,
        );
        if (
          !Number.isFinite(correction.score) ||
          correction.score < 0 ||
          correction.score > 100
        )
          throw new BadRequestException('Resultado de partida inválido.');
        current.correction = correction;
        current.submitted_at = new Date();
        await repository.save(current);
        initialDebit = true;
      });
    }
    return initialDebit;
  }
}
