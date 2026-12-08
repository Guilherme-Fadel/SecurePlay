import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Put,
  Request,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom, SemDadosDeAlunos } from '../../auth/permissoes';
import { SalvarPlanoDto } from './plano-aula.dto';
import { PlanoAulaTurmaService } from './plano-aula-turma.service';

type AtorRequest = { user: { userId: number } };

/**
 * Plano de aula na turma (P6). Ler: professor vinculado, coordenação, direção,
 * plataforma e suporte. Adaptar para a turma: quem edita o pedagógico
 * (professor vinculado, coordenação, direção e plataforma). Aluno = 403 pelo
 * papel; o escopo da turma é conferido no serviço. Sem dado de aluno.
 */
@Controller('turmas/:turmaId/planos-aula')
@Roles(...papeisCom('turma.ver'))
export class PlanoAulaTurmaController {
  constructor(private readonly planos: PlanoAulaTurmaService) {}

  @Get()
  @SemDadosDeAlunos()
  listar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return this.planos.planosDaTurma(req.user.userId, turmaId);
  }

  @Get(':moduloId')
  @SemDadosDeAlunos()
  obter(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('moduloId', ParseIntPipe) moduloId: number,
  ) {
    return this.planos.planoDaTurma(req.user.userId, turmaId, moduloId);
  }

  @Get(':moduloId/edicao')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  @SemDadosDeAlunos()
  edicao(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('moduloId', ParseIntPipe) moduloId: number,
  ) {
    return this.planos.edicao(req.user.userId, turmaId, moduloId);
  }

  @Put(':moduloId')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  salvar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('moduloId', ParseIntPipe) moduloId: number,
    @Body() dto: SalvarPlanoDto,
  ) {
    return this.planos.salvar(req.user.userId, turmaId, moduloId, dto);
  }

  @Delete(':moduloId')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  @HttpCode(204)
  restaurar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('moduloId', ParseIntPipe) moduloId: number,
  ) {
    return this.planos.restaurar(req.user.userId, turmaId, moduloId);
  }
}
