import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { PlatformAdminController } from './platform-admin.controller';
import { AdminService } from './admin.service';
import { AdminPainelService } from './painel/admin-painel.service';
import {
  AdminPainelController,
  PlatformAdminPainelController,
} from './painel/admin-painel.controller';
import { UsuarioAtividadeService } from './usuarios/usuario-atividade.service';
import {
  AdminUsuarioAtividadeController,
  PlatformUsuarioAtividadeController,
} from './usuarios/usuario-atividade.controller';
import { ConvitesController } from './convites.controller';
import { ConvitesService } from './convites.service';
import { conviteProviders } from './convite.providers';
import { empresaProviders } from '../empresa/empresa.providers';
import { usuarioProviders } from '../usuario/usuario.providers';
import { DatabaseModule } from '../database/database.molule';
import { S3Service } from '../conteudo/s3/s3.service';
import { RegistrationModule } from '../registration/registration.module';
import { RetencaoService } from './lgpd/retencao.service';
import { RedisModule } from '../redis/redis.module';
import { LgpdService } from './lgpd/lgpd.service';
import {
  AdminLgpdController,
  PlatformLgpdController,
} from './lgpd/lgpd.controller';
import { AdminAuditService } from './admin-audit.service';
import { SchoolPilotService } from './school-pilot.service';
import { PlatformRecordsService } from './platform-records.service';
import { PlatformRecordsController } from './platform-records.controller';
import { CompanyRegistrationService } from './company-registration.service';
import {
  PlatformCompanyRegistrationController,
  OwnCompanyRegistrationController,
} from './company-registration.controller';

@Module({
  imports: [DatabaseModule, RegistrationModule, RedisModule],
  controllers: [
    AdminController,
    AdminPainelController,
    PlatformAdminPainelController,
    AdminUsuarioAtividadeController,
    PlatformUsuarioAtividadeController,
    AdminLgpdController,
    PlatformLgpdController,
    ConvitesController,
    PlatformAdminController,
    PlatformRecordsController,
    PlatformCompanyRegistrationController,
    OwnCompanyRegistrationController,
  ],
  providers: [
    ...empresaProviders,
    ...usuarioProviders,
    ...conviteProviders,
    AdminService,
    AdminPainelService,
    UsuarioAtividadeService,
    LgpdService,
    RetencaoService,
    ConvitesService,
    AdminAuditService,
    SchoolPilotService,
    PlatformRecordsService,
    CompanyRegistrationService,
    S3Service,
  ],
  exports: [AdminService, ...empresaProviders],
})
export class AdminModule {}
