import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Request,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsInt, Max, Min } from 'class-validator';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom } from '../../auth/permissoes';
import { TurmaPainelService } from './turma-painel.service';

type AtorRequest = { user: { userId: number } };

class ConvitesEmLoteDto {
  @IsInt()
  @Min(1)
  @Max(60)
  quantidade: number;
}

/** Painel e ferramentas da turma para professor, admin da escola e plataforma. */
@Controller('turmas/:turmaId')
@Roles(...papeisCom('turma.ver'))
export class TurmaPainelController {
  constructor(private readonly service: TurmaPainelService) {}

  @Get('painel')
  painel(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return this.service.painel(req.user.userId, turmaId);
  }

  @Get('alunos/:alunoId/atividade')
  atividade(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('alunoId', ParseIntPipe) alunoId: number,
  ) {
    return this.service.atividadeDoAluno(req.user.userId, turmaId, alunoId);
  }

  @Post('alunos/:alunoId/redefinicao-acesso')
  @Roles(...papeisCom('turma.gerir_alunos'))
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  redefinir(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('alunoId', ParseIntPipe) alunoId: number,
  ) {
    return this.service.redefinirAcesso(req.user.userId, turmaId, alunoId);
  }

  @Post('convites-em-lote')
  @Roles(...papeisCom('turma.gerir_alunos'))
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  convitesEmLote(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: ConvitesEmLoteDto,
  ) {
    return this.service.convitesEmLote(
      req.user.userId,
      turmaId,
      dto.quantidade,
    );
  }
}
