import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Request,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '../auth/roles.enum';
import { Roles } from '../auth/roles.decorator';
import { papeisCom } from '../auth/permissoes';
import { AoVivoService } from './ao-vivo.service';
import { AoVivoAlunoService } from './ao-vivo-aluno.service';
import { AoVivoRegistroService } from './ao-vivo-registro.service';
import { CriarSalaAoVivoDto, ListarSalasAoVivoDto } from './ao-vivo.dto';

type AtorRequest = { user: { userId: number } };

/** Modo ao vivo da turma: professores vinculados, admin da escola e plataforma (escopo no service). */
@Controller('turmas/:turmaId/ao-vivo')
@Roles(...papeisCom('turma.ver'))
export class AoVivoController {
  constructor(
    private readonly aoVivo: AoVivoService,
    private readonly registro: AoVivoRegistroService,
  ) {}

  @Get('opcoes')
  opcoes(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return this.aoVivo.opcoes(req.user.userId, turmaId);
  }

  /** Sala aberta da turma (para retomar a apresentação); `null` se não há. */
  @Get('aberta')
  async aberta(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return { sala: await this.aoVivo.salaAberta(req.user.userId, turmaId) };
  }

  @Post()
  @Roles(...papeisCom('turma.editar_pedagogico'))
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  criar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: CriarSalaAoVivoDto,
  ) {
    return this.aoVivo.criar(req.user.userId, turmaId, dto);
  }

  @Post(':salaId/encerrar')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  @HttpCode(200)
  encerrar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('salaId', new ParseUUIDPipe()) salaId: string,
  ) {
    return this.aoVivo.encerrarPelaTurma(req.user.userId, turmaId, salaId);
  }

  /** Relatório: salas encerradas da turma. */
  @Get('salas')
  listar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Query() filtros: ListarSalasAoVivoDto,
  ) {
    return this.registro.listar(req.user.userId, turmaId, filtros);
  }

  @Get('salas/:id')
  detalhe(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.registro.detalhe(req.user.userId, turmaId, id);
  }
}

/** Sala aberta da turma do próprio aluno (aviso da Home); o usuário vem da sessão. */
@Controller('minha-sala-ao-vivo')
@Roles(Role.USER)
export class MinhaSalaAoVivoController {
  constructor(private readonly alunos: AoVivoAlunoService) {}

  @Get()
  minha(@Request() req: AtorRequest) {
    return this.alunos.minhaSala(req.user.userId);
  }
}
