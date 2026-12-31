import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { RedisModule } from '../redis/redis.module';
import { GamificationModule } from '../common/gamification/gamification.module';
import { ArcadeController } from './arcade.controller';
import { ArcadeService } from './arcade.service';
import { TokenService } from './token.service';
import { arcadeProviders } from './arcade.providers';
import { questionProviders } from '../question/question.providers';
import { QuizRelampagoHandler } from './games/quiz-relampago.handler';
import { PhishingHandler } from './games/phishing.handler';
import { DataClassifyHandler } from './games/data-classify.handler';
import { PalavraHandler } from './games/palavra.handler';
import { ArcadeSubmissionService } from './arcade-submission.service';
import { ArcadeRunStore } from './arcade-run.store';
import { PalavraRunService } from './palavra-run.service';
import { ArcadeConteudoController } from './admin/arcade-conteudo.controller';
import { ArcadeConteudoService } from './admin/arcade-conteudo.service';
import { NivelJogoService } from './nivel/nivel-jogo.service';

@Module({
  imports: [DatabaseModule, RedisModule, GamificationModule],
  controllers: [ArcadeController, ArcadeConteudoController],
  providers: [
    ...arcadeProviders,
    ...questionProviders,
    TokenService,
    QuizRelampagoHandler,
    PhishingHandler,
    DataClassifyHandler,
    PalavraHandler,
    ArcadeService,
    ArcadeSubmissionService,
    ArcadeRunStore,
    PalavraRunService,
    ArcadeConteudoService,
    NivelJogoService,
  ],
  exports: [TokenService, ArcadeService],
})
export class ArcadeModule {}
