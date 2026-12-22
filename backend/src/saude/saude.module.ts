import { Module } from '@nestjs/common';
import { RedisModule } from '../redis/redis.module';
import { MetricasService } from './metricas.service';

@Module({
  imports: [RedisModule],
  providers: [MetricasService],
  exports: [MetricasService],
})
export class SaudeModule {}
