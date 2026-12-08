import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { RedisModule } from '../redis/redis.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationModule } from '../notification/notification.module';
import { moduloProviders } from './modulo/modulo.providers';
import { aulaProviders } from './aula/aula.providers';
import { usuarioAulaProviders } from './usuario-aula/usuario-aula.providers';
import { aulaQuizProviders } from './aula-quiz/aula-quiz.providers';
import { usuarioStatsProviders } from '../usuario-stats/usuario-stats.providers';
import { ModuloService } from './modulo/modulo.service';
import { AulaService } from './aula/aula.service';
import { ModuloController } from './modulo/modulo.controller';
import { AulaController } from './aula/aula.controller';
import { AulaQuizController } from './aula-quiz/aula-quiz.controller';
import { S3Service } from './s3/s3.service';
import { UploadController } from './s3/upload.controller';
import { UiAssetsController } from './s3/ui-assets.controller';
import { GamificationModule } from '../common/gamification/gamification.module';
import { TurmaModule } from '../turma/turma.module';
import { CertificadoModule } from '../certificado/certificado.module';
import { aulaVersaoProviders } from './aula-versao/aula-versao.providers';
import { AdminAulasController } from './admin-aulas/admin-aulas.controller';
import { AdminAulasService } from './admin-aulas/admin-aulas.service';
import { AdminAulasPublicacaoService } from './admin-aulas/admin-aulas-publicacao.service';
import { AuditoriaAulas } from './admin-aulas/admin-aulas.suporte';
import { AdminModulosService } from './admin-aulas/admin-modulos.service';
import { AdminAuditService } from '../admin/admin-audit.service';
import { AdminBnccController } from './bncc/admin-bncc.controller';
import { BnccTurmaController } from './bncc/bncc-turma.controller';
import { BnccService } from './bncc/bncc.service';
import { BnccTurmaService } from './bncc/bncc-turma.service';
import { AdminPlanoAulaController } from './plano-aula/admin-plano-aula.controller';
import { PlanoAulaTurmaController } from './plano-aula/plano-aula-turma.controller';
import { PlanoAulaService } from './plano-aula/plano-aula.service';
import { PlanoAulaTurmaService } from './plano-aula/plano-aula-turma.service';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    AuthModule,
    NotificationModule,
    GamificationModule,
    TurmaModule,
    CertificadoModule,
  ],
  controllers: [
    ModuloController,
    AulaController,
    AulaQuizController,
    UploadController,
    UiAssetsController,
    AdminAulasController,
    AdminBnccController,
    BnccTurmaController,
    AdminPlanoAulaController,
    PlanoAulaTurmaController,
  ],
  providers: [
    ...moduloProviders,
    ...aulaProviders,
    ...usuarioAulaProviders,
    ...aulaQuizProviders,
    ...usuarioStatsProviders,
    ...aulaVersaoProviders,
    ModuloService,
    AulaService,
    S3Service,
    AdminAuditService,
    AuditoriaAulas,
    AdminAulasService,
    AdminAulasPublicacaoService,
    AdminModulosService,
    BnccService,
    BnccTurmaService,
    PlanoAulaService,
    PlanoAulaTurmaService,
  ],
  exports: [ModuloService, AulaService, S3Service],
})
export class ConteudoModule {}
