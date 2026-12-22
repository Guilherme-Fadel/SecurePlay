import { Controller, Get, UseGuards, Req } from '@nestjs/common';
import { JwtAuthGuard } from './auth/auth.guard';
import type { FastifyRequest } from 'fastify';
import { Public } from './auth/public.decorator';

@Controller()
export class AppController {
  /** Liveness: só confirma que o processo responde. Prontidão fica em GET /health. */
  @Public()
  @Get()
  health() {
    return { status: 'ok' };
  }

  @UseGuards(JwtAuthGuard)
  @Get('home')
  home(@Req() req: FastifyRequest) {
    return {
      message: 'Acesso autorizado',
      user: (req as any).user,
    };
  }
}
