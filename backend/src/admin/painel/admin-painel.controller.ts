import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Request,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom, SemDadosDeAlunos } from '../../auth/permissoes';
import { AdminPainelService, periodoDoPainel } from './admin-painel.service';

type AdminRequest = { user: { userId: number } };

/** Painel da Visão geral da instituição (`?dias=7|30`). */
@Controller('admin/empresa')
@Roles(...papeisCom('escola.relatorios'))
export class AdminPainelController {
  constructor(private readonly painelService: AdminPainelService) {}

  @Get('painel')
  obterPainel(@Request() req: AdminRequest, @Query('dias') dias?: string) {
    return this.painelService.painelDoAdministrador(
      req.user.userId,
      periodoDoPainel(dias),
    );
  }
}

/** Painel da plataforma e de uma instituição escolhida no console. */
@Controller('platform/admin')
@Roles(...papeisCom('plataforma.ler'))
@SemDadosDeAlunos()
export class PlatformAdminPainelController {
  constructor(private readonly painelService: AdminPainelService) {}

  @Get('painel')
  obterPainelDaPlataforma(@Query('dias') dias?: string) {
    return this.painelService.painelDaPlataforma(periodoDoPainel(dias));
  }

  @Get('empresas/:empresaId/painel')
  obterPainelDaEmpresa(
    @Param('empresaId', ParseIntPipe) empresaId: number,
    @Query('dias') dias?: string,
  ) {
    return this.painelService.painelDaEmpresa(empresaId, periodoDoPainel(dias));
  }
}
