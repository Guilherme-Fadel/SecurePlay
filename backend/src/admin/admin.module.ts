import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { LeituraDoSuporteInterceptor } from './leitura-do-suporte.interceptor';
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
  PlatformAcessosGlobaisController,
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
import { TurmaPainelService } from './professor/turma-painel.service';
import { TurmaPainelController } from './professor/turma-painel.controller';
import { TurmaModule } from '../turma/turma.module';
import { RelatoriosService } from './relatorios/relatorios.service';
import { RelatoriosController } from './relatorios/relatorios.controller';
import { ExportacaoEscolarService } from './relatorios/escolar/exportacao-escolar.service';
import { ExportacaoEscolarController } from './relatorios/escolar/exportacao-escolar.controller';
import { RelatorioInstituicaoService } from './relatorios/instituicao/relatorio-instituicao.service';
import { RelatorioInstituicaoController } from './relatorios/instituicao/relatorio-instituicao.controller';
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
  imports: [DatabaseModule, RegistrationModule, TurmaModule, RedisModule],
  controllers: [
    AdminController,
    AdminPainelController,
    PlatformAdminPainelController,
    AdminUsuarioAtividadeController,
    PlatformUsuarioAtividadeController,
    PlatformAcessosGlobaisController,
    AdminLgpdController,
    TurmaPainelController,
    RelatoriosController,
    ExportacaoEscolarController,
    RelatorioInstituicaoController,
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
    TurmaPainelService,
    RelatoriosService,
    ExportacaoEscolarService,
    RelatorioInstituicaoService,
    RetencaoService,
    ConvitesService,
    AdminAuditService,
    SchoolPilotService,
    PlatformRecordsService,
    CompanyRegistrationService,
    S3Service,
    { provide: APP_INTERCEPTOR, useClass: LeituraDoSuporteInterceptor },
  ],
  exports: [AdminService, ...empresaProviders],
})
export class AdminModule {}
