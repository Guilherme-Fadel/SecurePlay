import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { CompanyFeaturesService } from '../common/features/company-features.service';
import { ArcadeRunStore } from './arcade-run.store';
import { ArcadeSubmissionService } from './arcade-submission.service';
import { ArcadeResult } from './arcade-rewards';
import { PalavraGuessDto } from './dto/arcade.dto';
import { ArcadeGame, ArcadeGameType } from './entities/arcade-game.entity';
import { PalavraHandler, PalavraView } from './games/palavra.handler';
import { TokenService } from './token.service';
import type { DificuldadePartida } from './nivel/nivel-regras';
import { NOME_DO_NIVEL } from './nivel/nivel-regras';

export interface PalavraGuessResult {
  payload: PalavraView;
  /** Recompensa da partida; nula enquanto não termina ou se a confirmação ficou pendente. */
  result: ArcadeResult | null;
}

/**
 * Palavra Secreta: uma partida por aluno e dia, sem ficha, com cada tentativa conferida
 * no servidor. A recompensa sai pelo mesmo fluxo idempotente do submit dos outros jogos.
 */
@Injectable()
export class PalavraRunService {
  private readonly logger = new Logger(PalavraRunService.name);

  constructor(
    private readonly runs: ArcadeRunStore,
    private readonly submissions: ArcadeSubmissionService,
    private readonly features: CompanyFeaturesService,
    private readonly tokens: TokenService,
    private readonly handler: PalavraHandler,
  ) {}

  /** Devolve a partida do dia (com tentativas e, se acabou, a resposta). */
  async start(
    user: number,
    game: ArcadeGame,
    dificuldade: DificuldadePartida | null = null,
  ) {
    const daily = await this.runs.openDaily(
      user,
      game,
      () => this.handler.buildRun(user, dificuldade ?? undefined),
      dificuldade,
    );
    // Terminou, mas a recompensa não foi confirmada (rede/Redis): conclui agora.
    if (daily.awaitingResult) await this.settle(user, daily.runId);
    return {
      runId: daily.runId,
      game: { slug: game.slug, title: game.title, gameType: game.game_type },
      payload: daily.payload,
      tokens: await this.tokens.getState(user),
      ...(daily.dificuldade
        ? {
            nivel: {
              nivel: daily.dificuldade.nivel,
              nome: NOME_DO_NIVEL[daily.dificuldade.nivel],
            },
          }
        : {}),
    };
  }

  /** Uma tentativa. Run de outro aluno ou de outro jogo é "inválida". */
  async guess(
    user: number,
    runId: string,
    dto: PalavraGuessDto,
  ): Promise<PalavraGuessResult> {
    const run = await this.runs.resolve(user, runId);
    if (run.game_type !== ArcadeGameType.PALAVRA)
      throw new BadRequestException('Partida inválida.');
    if (!run.completed) await this.features.requireGame(user, run.slug);
    const played = await this.runs.palavraGuess(
      user,
      runId,
      dto.guess,
      dto.attempt,
    );
    return {
      payload: played.payload,
      result: played.finished ? await this.settle(user, runId) : null,
    };
  }

  /** A correção já está gravada; se a confirmação falhar, a conciliação conclui depois. */
  private async settle(
    user: number,
    runId: string,
  ): Promise<ArcadeResult | null> {
    try {
      return await this.submissions.submit(user, runId, {});
    } catch {
      this.logger.warn(`Recompensa pendente de conciliação ${runId}`);
      return null;
    }
  }
}
