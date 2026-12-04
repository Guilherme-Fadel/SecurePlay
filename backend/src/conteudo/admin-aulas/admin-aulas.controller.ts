import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Request,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../../auth/roles.decorator';
import { Role } from '../../auth/roles.enum';
import {
  ArteModuloDto,
  AulaMetadadosDto,
  CriarAulaDto,
  CriarModuloDto,
  ModuloMetadadosDto,
  MidiaDto,
  OrdemAulasDto,
  PublicarDto,
  SalvarRascunhoDto,
} from './admin-aulas.dto';
import { AdminAulasService } from './admin-aulas.service';
import { AdminAulasPublicacaoService } from './admin-aulas-publicacao.service';
import { AdminModulosService } from './admin-modulos.service';

type AdminRequest = { user: { userId: number } };

/** Construtor de aulas (ADR 0004). Só o administrador da plataforma. */
@Controller('platform/admin/conteudo')
@Roles(Role.PLATFORM_ADMIN)
export class AdminAulasController {
  constructor(
    private readonly catalogo: AdminAulasService,
    private readonly publicacao: AdminAulasPublicacaoService,
    private readonly modulos: AdminModulosService,
  ) {}

  @Get('modulos')
  listarModulos() {
    return this.catalogo.listarModulos();
  }

  @Post('modulos')
  criarModulo(@Request() req: AdminRequest, @Body() dto: CriarModuloDto) {
    return this.modulos.criar(req.user.userId, dto);
  }

  @Get('modulos/:id')
  detalheModulo(@Param('id', ParseIntPipe) id: number) {
    return this.modulos.detalhe(id);
  }

  @Patch('modulos/:id')
  atualizarModulo(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ModuloMetadadosDto,
  ) {
    return this.modulos.atualizar(req.user.userId, id, dto);
  }

  @Delete('modulos/:id')
  @HttpCode(204)
  excluirModulo(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.modulos.excluir(req.user.userId, id);
  }

  @Post('modulos/:id/arte')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  arteModulo(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ArteModuloDto,
  ) {
    return this.modulos.presignArte(id, dto);
  }

  @Patch('modulos/:id/ordem')
  @HttpCode(204)
  reordenar(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: OrdemAulasDto,
  ) {
    return this.catalogo.reordenar(req.user.userId, id, dto);
  }

  @Post('aulas')
  criar(@Request() req: AdminRequest, @Body() dto: CriarAulaDto) {
    return this.catalogo.criarAula(req.user.userId, dto);
  }

  @Get('aulas/:id')
  detalhe(@Param('id', ParseIntPipe) id: number) {
    return this.catalogo.detalhe(id);
  }

  @Patch('aulas/:id')
  atualizar(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AulaMetadadosDto,
  ) {
    return this.catalogo.atualizarMetadados(req.user.userId, id, dto);
  }

  @Delete('aulas/:id')
  @HttpCode(204)
  excluir(@Request() req: AdminRequest, @Param('id', ParseIntPipe) id: number) {
    return this.catalogo.excluir(req.user.userId, id);
  }

  @Put('aulas/:id/rascunho')
  @Throttle({ short: { limit: 60, ttl: 60000 } })
  salvarRascunho(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SalvarRascunhoDto,
  ) {
    return this.publicacao.salvarRascunho(req.user.userId, id, dto);
  }

  @Delete('aulas/:id/rascunho')
  @HttpCode(204)
  descartarRascunho(@Param('id', ParseIntPipe) id: number) {
    return this.publicacao.descartarRascunho(id);
  }

  @Post('aulas/:id/publicar')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  publicar(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PublicarDto,
  ) {
    return this.publicacao.publicar(req.user.userId, id, dto);
  }

  @Post('aulas/:id/despublicar')
  @HttpCode(204)
  despublicar(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.publicacao.despublicar(req.user.userId, id);
  }

  @Get('aulas/:id/versoes')
  versoes(@Param('id', ParseIntPipe) id: number) {
    return this.publicacao.versoes(id);
  }

  @Post('aulas/:id/versoes/:numero/restaurar')
  restaurar(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('numero', ParseIntPipe) numero: number,
  ) {
    return this.publicacao.restaurar(req.user.userId, id, numero);
  }

  @Get('aulas/:id/previa')
  previa(@Param('id', ParseIntPipe) id: number) {
    return this.publicacao.previa(id);
  }

  @Post('aulas/:id/midia')
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  midia(@Param('id', ParseIntPipe) id: number, @Body() dto: MidiaDto) {
    return this.catalogo.presignMidia(id, dto);
  }
}
