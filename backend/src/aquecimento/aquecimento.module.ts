import { Module } from '@nestjs/common';
import { ArcadeModule } from '../arcade/arcade.module';
import { DashboardModule } from '../dashboard/dashboard.module';
import { DatabaseModule } from '../database/database.molule';
import { AquecimentoService } from './aquecimento.service';

@Module({
  imports: [DatabaseModule, DashboardModule, ArcadeModule],
  providers: [AquecimentoService],
})
export class AquecimentoModule {}
