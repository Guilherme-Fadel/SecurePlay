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
import { TurmaJogosController } from './turma-jogos.controller';
import { TurmaJogosService } from './turma-jogos.service';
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
import {
  DesafiosController,
  MeuDesafioController,
} from './desafios/desafios.controller';
import { DesafiosService } from './desafios/desafios.service';
import { DesafiosAvaliacaoService } from './desafios/desafios-avaliacao.service';
import { MeuDesafioService } from './desafios/meu-desafio.service';

@Module({
  imports: [DatabaseModule, NotificationModule],
  controllers: [
    TurmaAdminController,
    TurmaPlatformController,
    TurmaPlatformGlobalController,
    JornadaController,
    TurmaJogosController,
    TurmaAvisosAdminController,
    TurmaAvisosPlatformController,
    ImportacaoAlunosController,
    TarefasController,
    MinhasTarefasController,
    DesafiosController,
    MeuDesafioController,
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
    TurmaJogosService,
    ImportacaoAlunosService,
    TarefasService,
    TarefasAvisosService,
    MinhasTarefasService,
    DesafiosService,
    DesafiosAvaliacaoService,
    MeuDesafioService,
  ],
  exports: [...turmaProviders, JornadaTurmaService, TurmaAcessoService],
})
export class TurmaModule {}
