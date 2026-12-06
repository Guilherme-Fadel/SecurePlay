import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { RegistrationModule } from '../registration/registration.module';
import { RedisModule } from '../redis/redis.module';
import { NotificationModule } from '../notification/notification.module';
import { AdminAuditService } from '../admin/admin-audit.service';
import { RelatorioInstituicaoService } from '../admin/relatorios/instituicao/relatorio-instituicao.service';
import { RelatoriosEmailController } from './relatorios-email.controller';
import { RelatoriosEmailPreferenciasService } from './relatorios-email-preferencias.service';
import { RelatoriosEmailService } from './relatorios-email.service';

@Module({
  imports: [
    DatabaseModule,
    RegistrationModule,
    RedisModule,
    NotificationModule,
  ],
  controllers: [RelatoriosEmailController],
  // Serviços sem estado sobre DATA_SOURCE: instâncias locais evitam import circular com AdminModule.
  providers: [
    AdminAuditService,
    RelatorioInstituicaoService,
    RelatoriosEmailPreferenciasService,
    RelatoriosEmailService,
  ],
})
export class RelatoriosEmailModule {}
