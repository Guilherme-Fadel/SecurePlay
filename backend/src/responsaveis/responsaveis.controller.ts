import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Request,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { Role } from '../auth/roles.enum';
import { ResponsaveisService } from './responsaveis.service';
import { ResponsaveisPublicoService } from './responsaveis-publico.service';
import { EmailResponsavelDto, TokenResponsavelDto } from './responsaveis.dto';

type AtorRequest = { user: { userId: number } };

/**
 * Responsáveis do aluno na gestão da turma: professor vinculado, admin da escola
 * e plataforma (escopo no serviço; fora dele, 404). O aluno não tem rota aqui.
 */
@Controller('turmas/:turmaId/alunos/:alunoId/responsaveis')
@Roles(Role.ADMIN, Role.TEACHER, Role.PLATFORM_ADMIN)
export class ResponsaveisGestaoController {
  constructor(private readonly responsaveis: ResponsaveisService) {}

  @Get()
  listar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('alunoId', ParseIntPipe) alunoId: number,
  ) {
    return this.responsaveis.listar(req.user.userId, turmaId, alunoId);
  }

  @Post()
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  adicionar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('alunoId', ParseIntPipe) alunoId: number,
    @Body() dto: EmailResponsavelDto,
  ) {
    return this.responsaveis.adicionar(
      req.user.userId,
      turmaId,
      alunoId,
      dto.email,
    );
  }

  @Post('relatorio')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  relatorio(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('alunoId', ParseIntPipe) alunoId: number,
  ) {
    return this.responsaveis.gerarRelatorio(req.user.userId, turmaId, alunoId);
  }

  /** E-mail completo só aqui, para editar; a lista mostra mascarado. */
  @Get(':id')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  obter(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('alunoId', ParseIntPipe) alunoId: number,
    @Param('id', ParseIntPipe) id: number,
    @Res({ passthrough: true }) resposta: FastifyReply,
  ) {
    void resposta.header('Cache-Control', 'private, no-store');
    return this.responsaveis.obter(req.user.userId, turmaId, alunoId, id);
  }

  @Put(':id')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  editar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('alunoId', ParseIntPipe) alunoId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EmailResponsavelDto,
  ) {
    return this.responsaveis.editar(
      req.user.userId,
      turmaId,
      alunoId,
      id,
      dto.email,
    );
  }

  @Delete(':id')
  remover(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('alunoId', ParseIntPipe) alunoId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.responsaveis.remover(req.user.userId, turmaId, alunoId, id);
  }

  @Post(':id/reenviar')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  reenviar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('alunoId', ParseIntPipe) alunoId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.responsaveis.reenviar(req.user.userId, turmaId, alunoId, id);
  }
}

/** Cabeçalhos das rotas por token: nada em cache e o token não vaza por Referer. */
function semRastro(resposta: FastifyReply) {
  void resposta
    .header('Cache-Control', 'no-store')
    .header('Referrer-Policy', 'no-referrer')
    .header('X-Robots-Tag', 'noindex, nofollow');
}

/**
 * Rotas públicas do responsável, só com o token (sem login). Token errado, usado,
 * vencido ou de quem se descadastrou recebe sempre o mesmo 404 genérico.
 */
@Controller('responsaveis')
export class ResponsaveisPublicoController {
  constructor(private readonly responsaveis: ResponsaveisPublicoService) {}

  @Public()
  @Post('confirmar')
  @HttpCode(200)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  confirmar(
    @Body() dto: TokenResponsavelDto,
    @Res({ passthrough: true }) resposta: FastifyReply,
  ) {
    semRastro(resposta);
    return this.responsaveis.confirmar(dto.token);
  }

  @Public()
  @Post('descadastrar')
  @HttpCode(200)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  descadastrar(
    @Body() dto: TokenResponsavelDto,
    @Res({ passthrough: true }) resposta: FastifyReply,
  ) {
    semRastro(resposta);
    return this.responsaveis.descadastrar(dto.token);
  }

  @Public()
  @Get('relatorio/:token')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  relatorio(
    @Param('token') token: string,
    @Res({ passthrough: true }) resposta: FastifyReply,
  ) {
    semRastro(resposta);
    return this.responsaveis.relatorio(token);
  }
}
