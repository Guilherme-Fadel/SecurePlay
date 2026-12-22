import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { TurmaModule } from '../turma/turma.module';
import { RegistrationModule } from '../registration/registration.module';
import { RedisModule } from '../redis/redis.module';
import { NotificationModule } from '../notification/notification.module';
import { AdminAuditService } from '../admin/admin-audit.service';
import { ResponsaveisService } from './responsaveis.service';
import { ResponsaveisPublicoService } from './responsaveis-publico.service';
import { ResponsaveisEnvioService } from './responsaveis-envio.service';
import { ResponsaveisResumoService } from './responsaveis-resumo.service';
import {
  ResponsaveisGestaoController,
  ResponsaveisPublicoController,
} from './responsaveis.controller';

@Module({
  imports: [
    DatabaseModule,
    TurmaModule,
    RegistrationModule,
    RedisModule,
    NotificationModule,
  ],
  controllers: [ResponsaveisGestaoController, ResponsaveisPublicoController],
  // Serviço sem estado sobre DATA_SOURCE: instância local evita import circular com AdminModule.
  providers: [
    AdminAuditService,
    ResponsaveisService,
    ResponsaveisPublicoService,
    ResponsaveisEnvioService,
    ResponsaveisResumoService,
  ],
  exports: [ResponsaveisEnvioService],
})
export class ResponsaveisModule {}
