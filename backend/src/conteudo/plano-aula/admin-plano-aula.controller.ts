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
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../../auth/roles.decorator';
import { Role } from '../../auth/roles.enum';
import {
  MaterialPlanoDto,
  PublicarPlanoDto,
  SalvarPlanoDto,
} from './plano-aula.dto';
import { PlanoAulaService } from './plano-aula.service';

type AdminRequest = { user: { userId: number } };

/** Plano de aula do módulo no console (P6). Só o administrador da plataforma. */
@Controller('platform/admin/conteudo/modulos/:moduloId/plano-aula')
@Roles(Role.PLATFORM_ADMIN)
export class AdminPlanoAulaController {
  constructor(private readonly planos: PlanoAulaService) {}

  @Get()
  obter(@Param('moduloId', ParseIntPipe) moduloId: number) {
    return this.planos.obter(moduloId);
  }

  @Put('rascunho')
  @Throttle({ short: { limit: 60, ttl: 60000 } })
  salvarRascunho(
    @Request() req: AdminRequest,
    @Param('moduloId', ParseIntPipe) moduloId: number,
    @Body() dto: SalvarPlanoDto,
  ) {
    return this.planos.salvarRascunho(req.user.userId, moduloId, dto);
  }

  @Delete('rascunho')
  @HttpCode(204)
  descartarRascunho(@Param('moduloId', ParseIntPipe) moduloId: number) {
    return this.planos.descartarRascunho(moduloId);
  }

  @Post('publicar')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  publicar(
    @Request() req: AdminRequest,
    @Param('moduloId', ParseIntPipe) moduloId: number,
    @Body() dto: PublicarPlanoDto,
  ) {
    return this.planos.publicar(req.user.userId, moduloId, dto);
  }

  @Post('material')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  material(
    @Param('moduloId', ParseIntPipe) moduloId: number,
    @Body() dto: MaterialPlanoDto,
  ) {
    return this.planos.presignMaterial(moduloId, dto.contentType);
  }
}
