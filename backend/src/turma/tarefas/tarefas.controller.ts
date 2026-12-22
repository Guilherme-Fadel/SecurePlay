import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Request,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom } from '../../auth/permissoes';
import { Role } from '../../auth/roles.enum';
import { TarefasService } from './tarefas.service';
import { MinhasTarefasService } from './minhas-tarefas.service';
import {
  CriarTarefaDto,
  EditarTarefaDto,
  ListarTarefasDto,
} from './tarefas.dto';

type AtorRequest = { user: { userId: number } };

/** Tarefas da turma: professores vinculados, admin da escola e plataforma (escopo no service). */
@Controller('turmas/:turmaId/tarefas')
@Roles(...papeisCom('turma.ver'))
export class TarefasController {
  constructor(private readonly tarefas: TarefasService) {}

  @Get()
  listar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Query() filtros: ListarTarefasDto,
  ) {
    return this.tarefas.listar(req.user.userId, turmaId, filtros);
  }

  @Get('opcoes')
  opcoes(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return this.tarefas.opcoes(req.user.userId, turmaId);
  }

  @Post()
  @Roles(...papeisCom('turma.editar_pedagogico'))
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  criar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: CriarTarefaDto,
  ) {
    return this.tarefas.criar(req.user.userId, turmaId, dto);
  }

  @Put(':id')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  editar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EditarTarefaDto,
  ) {
    return this.tarefas.editar(req.user.userId, turmaId, id, dto);
  }

  @Post(':id/cancelar')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  cancelar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.tarefas.cancelar(req.user.userId, turmaId, id);
  }

  @Get(':id/acompanhamento')
  acompanhamento(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.tarefas.acompanhamento(req.user.userId, turmaId, id);
  }
}

/** Tarefas do próprio aluno; o usuário vem da sessão, nunca da URL. */
@Controller('minhas-tarefas')
@Roles(Role.USER)
export class MinhasTarefasController {
  constructor(private readonly tarefas: MinhasTarefasService) {}

  @Get()
  minhas(@Request() req: AtorRequest) {
    return this.tarefas.listar(req.user.userId);
  }
}
