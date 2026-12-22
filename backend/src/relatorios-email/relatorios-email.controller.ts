import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { RelatoriosEmailPreferenciasService } from './relatorios-email-preferencias.service';
import {
  PreferenciaRelatorioEmailDto,
  TokenRelatorioEmailDto,
} from './relatorios-email.dto';

type AtorRequest = { user: { userId: number } };

/**
 * Relatórios agendados por e-mail (R7). O interruptor é sempre da própria conta
 * (id da sessão; o tipo vem do papel): professor (resumo semanal das turmas) e
 * administrador da escola (relatório mensal). O descadastro do e-mail é público,
 * só com o token.
 */
@Controller('relatorios-email')
export class RelatoriosEmailController {
  constructor(
    private readonly preferencias: RelatoriosEmailPreferenciasService,
  ) {}

  @Get('preferencia')
  @Roles(Role.TEACHER, Role.ADMIN)
  obter(
    @Request() req: AtorRequest,
    @Res({ passthrough: true }) resposta: FastifyReply,
  ) {
    void resposta.header('Cache-Control', 'private, no-store');
    return this.preferencias.daConta(req.user.userId);
  }

  @Put('preferencia')
  @Roles(Role.TEACHER, Role.ADMIN)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  definir(
    @Request() req: AtorRequest,
    @Body() dto: PreferenciaRelatorioEmailDto,
  ) {
    return this.preferencias.definir(req.user.userId, dto.ativo);
  }

  @Public()
  @Post('descadastrar')
  @HttpCode(200)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  descadastrar(
    @Body() dto: TokenRelatorioEmailDto,
    @Res({ passthrough: true }) resposta: FastifyReply,
  ) {
    // Nada em cache e o token não vaza por Referer (como no descadastro do P8).
    void resposta
      .header('Cache-Control', 'no-store')
      .header('Referrer-Policy', 'no-referrer')
      .header('X-Robots-Tag', 'noindex, nofollow');
    return this.preferencias.descadastrar(dto.token);
  }
}
