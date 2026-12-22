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
import { Role } from '../../auth/roles.enum';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom } from '../../auth/permissoes';
import { LgpdService } from './lgpd.service';
import { AnonimizarUsuarioDto, RegistrarConsentimentoDto } from './lgpd.dto';

type AdminRequest = { user: { userId: number } };

/** Direitos do titular e consentimento na própria instituição. */
@Controller('admin/empresa/usuarios/:usuarioId')
@Roles(Role.ADMIN)
export class AdminLgpdController {
  constructor(private readonly service: LgpdService) {}

  private async ator(req: AdminRequest) {
    return {
      atorId: req.user.userId,
      empresaId: await this.service.empresaDoAdministrador(req.user.userId),
    };
  }

  @Get('privacidade')
  async privacidade(
    @Request() req: AdminRequest,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
  ) {
    return this.service.resumoPrivacidade(await this.ator(req), usuarioId);
  }

  @Get('dados')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  async exportar(
    @Request() req: AdminRequest,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
  ) {
    return this.service.exportarDados(await this.ator(req), usuarioId);
  }

  @Post('anonimizar')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  async anonimizar(
    @Request() req: AdminRequest,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @Body() dto: AnonimizarUsuarioDto,
  ) {
    return this.service.anonimizar(await this.ator(req), usuarioId, dto.motivo);
  }

  @Post('consentimento')
  async consentimento(
    @Request() req: AdminRequest,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @Body() dto: RegistrarConsentimentoDto,
  ) {
    return this.service.registrarConsentimento(
      await this.ator(req),
      usuarioId,
      dto.status,
      dto.observacao,
    );
  }
}

/** Os mesmos direitos para a plataforma, em qualquer instituição. */
@Controller('platform/admin/usuarios/:usuarioId')
@Roles(Role.PLATFORM_ADMIN)
export class PlatformLgpdController {
  constructor(private readonly service: LgpdService) {}

  @Get('privacidade')
  @Roles(...papeisCom('plataforma.ler'))
  privacidade(
    @Request() req: AdminRequest,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
  ) {
    return this.service.resumoPrivacidade(
      { atorId: req.user.userId, empresaId: null },
      usuarioId,
    );
  }

  @Get('dados')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  exportar(
    @Request() req: AdminRequest,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
  ) {
    return this.service.exportarDados(
      { atorId: req.user.userId, empresaId: null },
      usuarioId,
    );
  }

  @Post('anonimizar')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  anonimizar(
    @Request() req: AdminRequest,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @Body() dto: AnonimizarUsuarioDto,
  ) {
    return this.service.anonimizar(
      { atorId: req.user.userId, empresaId: null },
      usuarioId,
      dto.motivo,
    );
  }

  @Post('consentimento')
  consentimento(
    @Request() req: AdminRequest,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @Body() dto: RegistrarConsentimentoDto,
  ) {
    return this.service.registrarConsentimento(
      { atorId: req.user.userId, empresaId: null },
      usuarioId,
      dto.status,
      dto.observacao,
    );
  }
}
