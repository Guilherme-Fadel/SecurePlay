import { Body, Controller, Get, Put, Request, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { AcessibilidadeService } from './acessibilidade.service';
import { PreferenciaAcessibilidadeDto } from './acessibilidade.dto';
import { EscritaDaPropriaConta } from '../../auth/permissoes';

type AtorRequest = { user: { userId: number } };

/**
 * Acessibilidade e modo leitura (P10): qualquer pessoa logada lê e muda só as
 * próprias preferências (id da sessão). Campos extras no corpo são descartados
 * pelo ValidationPipe global (whitelist).
 */
@Controller('usuarios/me/acessibilidade')
export class AcessibilidadeController {
  constructor(private readonly acessibilidade: AcessibilidadeService) {}

  @Get()
  obter(
    @Request() req: AtorRequest,
    @Res({ passthrough: true }) resposta: FastifyReply,
  ) {
    void resposta.header('Cache-Control', 'private, no-store');
    return this.acessibilidade.daConta(req.user.userId);
  }

  @Put()
  @EscritaDaPropriaConta()
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  definir(
    @Request() req: AtorRequest,
    @Body() dto: PreferenciaAcessibilidadeDto,
  ) {
    return this.acessibilidade.definir(req.user.userId, dto);
  }
}
