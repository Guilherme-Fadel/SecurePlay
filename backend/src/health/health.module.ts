import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { RedisModule } from '../redis/redis.module';
import { HealthController } from './health.controller';
import {
  HEALTH_CACHE_MS,
  HEALTH_TIMEOUT_MS,
  HealthService,
} from './health.service';

@Module({
  imports: [DatabaseModule, RedisModule],
  controllers: [HealthController],
  providers: [
    HealthService,
    { provide: 'HEALTH_TIMEOUT_MS', useValue: HEALTH_TIMEOUT_MS },
    { provide: 'HEALTH_CACHE_MS', useValue: HEALTH_CACHE_MS },
  ],
  exports: [HealthService],
})
export class HealthModule {}
