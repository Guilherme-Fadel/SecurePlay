import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator';
import { papeisCom, SemDadosDeAlunos } from '../auth/permissoes';
import type { JanelaSerie } from './metricas-leitura';
import {
  PainelSaudeService,
  type PainelSaude,
  type SerieDoPainel,
} from './painel-saude.service';

const JANELAS: readonly JanelaSerie[] = ['1h', '24h'];

/**
 * Painel de saúde do sistema (A10), só para a plataforma. Sem cache em nenhum
 * nível; o limite de taxa cobre a atualização a cada 60 s com folga.
 */
@Controller('platform/admin/saude')
@Roles(...papeisCom('plataforma.ler'))
@SemDadosDeAlunos()
export class PainelSaudeController {
  constructor(private readonly painel: PainelSaudeService) {}

  @Get()
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  @Header('Cache-Control', 'private, no-store')
  resumo(): Promise<PainelSaude> {
    return this.painel.painel();
  }

  @Get('serie')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  @Header('Cache-Control', 'private, no-store')
  serie(@Query('janela') janela?: string): Promise<SerieDoPainel> {
    const escolhida = (janela ?? '1h') as JanelaSerie;
    if (!JANELAS.includes(escolhida))
      throw new BadRequestException('Janela inválida: use 1h ou 24h');
    return this.painel.serie(escolhida);
  }
}
