import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { NotificationModule } from '../notification/notification.module';
import { AdminAuditService } from '../admin/admin-audit.service';
import { turmaProviders } from './turma.providers';
import { JornadaTurmaService } from './jornada-turma.service';
import { TurmaAcessoService } from './turma-acesso.service';
import { TurmaService } from './turma.service';
import { TurmaAdminController } from './turma-admin.controller';
import {
  TurmaPlatformController,
  TurmaPlatformGlobalController,
} from './turma-platform.controller';
import { JornadaController } from './jornada.controller';
import { ImportacaoAlunosController } from './importacao-alunos.controller';
import { ImportacaoAlunosService } from './importacao-alunos.service';
import { JornadaEdicaoService } from './jornada-edicao.service';
import { TurmaAvisosService } from './turma-avisos.service';
import {
  TurmaAvisosAdminController,
  TurmaAvisosPlatformController,
} from './turma-avisos.controller';
import {
  MinhasTarefasController,
  TarefasController,
} from './tarefas/tarefas.controller';
import { TarefasService } from './tarefas/tarefas.service';
import { TarefasAvisosService } from './tarefas/tarefas-avisos.service';
import { MinhasTarefasService } from './tarefas/minhas-tarefas.service';

@Module({
  imports: [DatabaseModule, NotificationModule],
  controllers: [
    TurmaAdminController,
    TurmaPlatformController,
    TurmaPlatformGlobalController,
    JornadaController,
    TurmaAvisosAdminController,
    TurmaAvisosPlatformController,
    ImportacaoAlunosController,
    TarefasController,
    MinhasTarefasController,
  ],
  providers: [
    ...turmaProviders,
    // Serviço sem estado sobre DATA_SOURCE: instância local evita import circular com AdminModule.
    AdminAuditService,
    JornadaTurmaService,
    TurmaAcessoService,
    TurmaService,
    TurmaAvisosService,
    JornadaEdicaoService,
    ImportacaoAlunosService,
    TarefasService,
    TarefasAvisosService,
    MinhasTarefasService,
  ],
  exports: [...turmaProviders, JornadaTurmaService, TurmaAcessoService],
})
export class TurmaModule {}
