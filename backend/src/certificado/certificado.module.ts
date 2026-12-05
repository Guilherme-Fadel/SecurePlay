import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { TurmaModule } from '../turma/turma.module';
import { AdminAuditService } from '../admin/admin-audit.service';
import { CertificadoService } from './certificado.service';
import {
  CertificadoGestaoController,
  CertificadoPublicoController,
  MeusCertificadosController,
} from './certificado.controller';

@Module({
  imports: [DatabaseModule, TurmaModule],
  controllers: [
    MeusCertificadosController,
    CertificadoGestaoController,
    CertificadoPublicoController,
  ],
  // Serviço sem estado sobre DATA_SOURCE: instância local evita import circular com AdminModule.
  providers: [AdminAuditService, CertificadoService],
  exports: [CertificadoService],
})
export class CertificadoModule {}
