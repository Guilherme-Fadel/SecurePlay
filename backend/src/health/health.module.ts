import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { RedisModule } from '../redis/redis.module';
import { HealthController } from './health.controller';
import { HEALTH_TIMEOUT_MS, HealthService } from './health.service';

@Module({
  imports: [DatabaseModule, RedisModule],
  controllers: [HealthController],
  providers: [
    HealthService,
    { provide: 'HEALTH_TIMEOUT_MS', useValue: HEALTH_TIMEOUT_MS },
  ],
})
export class HealthModule {}
