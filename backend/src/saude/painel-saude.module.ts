import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { RedisModule } from '../redis/redis.module';
import { HealthModule } from '../health/health.module';
import { NotificationModule } from '../notification/notification.module';
import { PainelSaudeController } from './painel-saude.controller';
import { PainelSaudeService } from './painel-saude.service';

/** Leitura do painel; a coleta fica no SaudeModule (sem dependências de domínio). */
@Module({
  imports: [DatabaseModule, RedisModule, HealthModule, NotificationModule],
  controllers: [PainelSaudeController],
  providers: [PainelSaudeService],
})
export class PainelSaudeModule {}
