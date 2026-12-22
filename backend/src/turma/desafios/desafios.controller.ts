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
import { DesafiosService } from './desafios.service';
import { MeuDesafioService } from './meu-desafio.service';
import {
  CriarDesafioDto,
  EditarDesafioDto,
  ListarDesafiosDto,
} from './desafios.dto';

type AtorRequest = { user: { userId: number } };

/** Desafio da semana da turma: professores vinculados, admin da escola e plataforma (escopo no service). */
@Controller('turmas/:turmaId/desafios')
@Roles(...papeisCom('turma.ver'))
export class DesafiosController {
  constructor(private readonly desafios: DesafiosService) {}

  @Get()
  listar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Query() filtros: ListarDesafiosDto,
  ) {
    return this.desafios.listar(req.user.userId, turmaId, filtros);
  }

  @Get('opcoes')
  opcoes(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return this.desafios.opcoes(req.user.userId, turmaId);
  }

  @Post()
  @Roles(...papeisCom('turma.editar_pedagogico'))
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  criar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: CriarDesafioDto,
  ) {
    return this.desafios.criar(req.user.userId, turmaId, dto);
  }

  @Get(':id')
  detalhe(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.desafios.detalhe(req.user.userId, turmaId, id);
  }

  @Put(':id')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  editar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EditarDesafioDto,
  ) {
    return this.desafios.editar(req.user.userId, turmaId, id, dto);
  }

  @Post(':id/cancelar')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  cancelar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.desafios.cancelar(req.user.userId, turmaId, id);
  }
}

/** Desafio da turma do próprio aluno; o usuário vem da sessão, nunca da URL. */
@Controller('minhas-turmas/desafio')
@Roles(Role.USER)
export class MeuDesafioController {
  constructor(private readonly desafio: MeuDesafioService) {}

  @Get()
  ver(@Request() req: AtorRequest) {
    return this.desafio.ver(req.user.userId);
  }
}
