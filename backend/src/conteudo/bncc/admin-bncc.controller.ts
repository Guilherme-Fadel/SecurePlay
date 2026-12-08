import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Request,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { Role } from '../../auth/roles.enum';
import { HabilidadeDto, ListarHabilidadesDto } from './bncc.dto';
import { BnccService } from './bncc.service';

type AdminRequest = { user: { userId: number } };

/**
 * Catálogo da BNCC no console (R8): só o administrador da plataforma cadastra
 * e edita. Não há exclusão: a habilidade é desativada e some do seletor.
 */
@Controller('platform/admin/conteudo/bncc')
@Roles(Role.PLATFORM_ADMIN)
export class AdminBnccController {
  constructor(private readonly bncc: BnccService) {}

  @Get()
  listar(@Query() filtros: ListarHabilidadesDto) {
    return this.bncc.listar(filtros);
  }

  @Post()
  criar(@Request() req: AdminRequest, @Body() dto: HabilidadeDto) {
    return this.bncc.criar(req.user.userId, dto);
  }

  @Patch(':id')
  atualizar(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: HabilidadeDto,
  ) {
    return this.bncc.atualizar(req.user.userId, id, dto);
  }
}
