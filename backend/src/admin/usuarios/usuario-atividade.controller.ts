import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Request,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom } from '../../auth/permissoes';
import { Role } from '../../auth/roles.enum';
import { UsuarioAtividadeService } from './usuario-atividade.service';

type AdminRequest = { user: { userId: number } };
const idsDaQuery = (ids?: string) =>
  (ids ?? '').split(',').map((id) => Number(id.trim()));

/** Acessos e atividade dos usuários da própria instituição. */
@Controller('admin/empresa')
@Roles(Role.ADMIN)
export class AdminUsuarioAtividadeController {
  constructor(private readonly service: UsuarioAtividadeService) {}

  @Get('acessos-usuarios')
  async acessos(@Request() req: AdminRequest, @Query('ids') ids?: string) {
    const empresaId = await this.service.empresaDoAdministrador(
      req.user.userId,
    );
    return this.service.acessosDosUsuarios(empresaId, idsDaQuery(ids));
  }

  @Get('usuarios/:id/atividade')
  async atividade(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const empresaId = await this.service.empresaDoAdministrador(
      req.user.userId,
    );
    return this.service.resumoDoUsuario(empresaId, id);
  }
}

/** Mesma leitura para a plataforma, na instituição escolhida. */
@Controller('platform/admin/empresas/:empresaId')
@Roles(...papeisCom('plataforma.ler'))
export class PlatformUsuarioAtividadeController {
  constructor(private readonly service: UsuarioAtividadeService) {}

  @Get('acessos-usuarios')
  acessos(
    @Param('empresaId', ParseIntPipe) empresaId: number,
    @Query('ids') ids?: string,
  ) {
    return this.service.acessosDosUsuarios(empresaId, idsDaQuery(ids));
  }

  @Get('usuarios/:id/atividade')
  atividade(
    @Param('empresaId', ParseIntPipe) empresaId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.service.resumoDoUsuario(empresaId, id);
  }
}

/** Último acesso dos usuários listados na visão de todas as instituições (só plataforma). */
@Controller('platform/admin')
@Roles(...papeisCom('plataforma.ler'))
export class PlatformAcessosGlobaisController {
  constructor(private readonly service: UsuarioAtividadeService) {}

  @Get('acessos-usuarios')
  acessos(@Query('ids') ids?: string) {
    return this.service.acessosDosUsuarios(null, idsDaQuery(ids));
  }
}
