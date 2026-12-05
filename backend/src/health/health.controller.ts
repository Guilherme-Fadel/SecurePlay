import { Controller, Get, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { Public } from '../auth/public.decorator';
import { HealthService, ResultadoSaude } from './health.service';

@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /**
   * Prontidão para o Render (healthCheckPath): banco e Redis com timeout curto.
   * 503 sem detalhes internos; não passa pelo filtro de exceções para não virar
   * alerta no Sentry a cada verificação.
   */
  @Public()
  @Get()
  async verificar(
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ResultadoSaude> {
    const resultado = await this.health.verificar();
    reply.header('cache-control', 'no-store');
    if (resultado.status !== 'ok') reply.code(503);
    return resultado;
  }
}
