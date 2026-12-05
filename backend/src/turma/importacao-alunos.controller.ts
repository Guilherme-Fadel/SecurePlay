import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Request,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { Roles } from '../auth/roles.decorator';
import { Role } from '../auth/roles.enum';
import { ImportacaoAlunosService } from './importacao-alunos.service';
import { modeloCsv } from './importacao-alunos';
import {
  ConfirmarImportacaoDto,
  PreviaImportacaoDto,
} from './dto/importar-alunos.dto';

type AtorRequest = { user: { userId: number } };

/**
 * Importação de alunos por planilha. Mesmo escopo da folha de acesso da turma:
 * professor vinculado, admin da escola da turma e plataforma; o serviço decide.
 */
@Controller('turmas/:turmaId/importacao-alunos')
@Roles(Role.TEACHER, Role.ADMIN, Role.PLATFORM_ADMIN)
export class ImportacaoAlunosController {
  constructor(private readonly service: ImportacaoAlunosService) {}

  /** Modelo estático (só o cabeçalho); não depende da turma nem de dados pessoais. */
  @Get('modelo')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  modelo(@Res() resposta: FastifyReply) {
    void resposta
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header(
        'Content-Disposition',
        'attachment; filename="modelo-importacao-alunos.csv"',
      )
      .header('Cache-Control', 'no-store')
      .send(modeloCsv());
  }

  @Post('previa')
  @HttpCode(200)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  previa(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: PreviaImportacaoDto,
  ) {
    return this.service.previa(req.user.userId, turmaId, dto.arquivo);
  }

  @Post()
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  confirmar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: ConfirmarImportacaoDto,
  ) {
    return this.service.confirmar(
      req.user.userId,
      turmaId,
      dto.arquivo,
      dto.assinatura,
    );
  }
}
