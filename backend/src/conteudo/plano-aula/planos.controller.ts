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
  Query,
  Request,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom, SemDadosDeAlunos } from '../../auth/permissoes';
import { ListarHabilidadesDto } from '../bncc/bncc.dto';
import {
  CriarPlanoDto,
  ListarPlanosDto,
  MaterialPlanoDto,
  SalvarPlanoDto,
  VincularTurmasDto,
} from './plano-aula.dto';
import { PlanosService } from './planos.service';
import { PlanosVinculosService } from './planos-vinculos.service';

type AtorRequest = { user: { userId: number } };

/**
 * Biblioteca de planos (P6): professor, coordenação e direção da escola.
 * Plataforma, suporte e aluno = 403 pelo papel. Quem escreveu altera, exclui e
 * vincula; a gestão lê os da escola e duplica. Sem dado de aluno.
 */
@Controller('planos')
@Roles(...papeisCom('escola.planos'))
@SemDadosDeAlunos()
export class PlanosController {
  constructor(
    private readonly planos: PlanosService,
    private readonly vinculos: PlanosVinculosService,
  ) {}

  @Get()
  listar(@Request() req: AtorRequest, @Query() filtros: ListarPlanosDto) {
    return this.planos.listar(req.user.userId, filtros);
  }

  @Get('catalogo')
  catalogo(@Request() req: AtorRequest) {
    return this.planos.catalogo(req.user.userId);
  }

  @Get('bncc')
  bncc(@Request() req: AtorRequest, @Query() filtros: ListarHabilidadesDto) {
    return this.planos.catalogoBncc(req.user.userId, filtros);
  }

  @Post('materiais')
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  material(@Request() req: AtorRequest, @Body() dto: MaterialPlanoDto) {
    return this.planos.presignMaterial(req.user.userId, dto.contentType);
  }

  @Post()
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  criar(@Request() req: AtorRequest, @Body() dto: CriarPlanoDto) {
    return this.planos.criar(req.user.userId, dto);
  }

  @Get(':id')
  obter(@Request() req: AtorRequest, @Param('id', ParseIntPipe) id: number) {
    return this.planos.obter(req.user.userId, id);
  }

  @Put(':id')
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  salvar(
    @Request() req: AtorRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SalvarPlanoDto,
  ) {
    return this.planos.atualizar(req.user.userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  excluir(@Request() req: AtorRequest, @Param('id', ParseIntPipe) id: number) {
    return this.planos.excluir(req.user.userId, id);
  }

  @Post(':id/duplicar')
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  duplicar(@Request() req: AtorRequest, @Param('id', ParseIntPipe) id: number) {
    return this.planos.duplicar(req.user.userId, id);
  }

  @Get(':id/turmas')
  turmas(@Request() req: AtorRequest, @Param('id', ParseIntPipe) id: number) {
    return this.vinculos.turmasDoPlano(req.user.userId, id);
  }

  @Put(':id/turmas')
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  vincular(
    @Request() req: AtorRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: VincularTurmasDto,
  ) {
    return this.vinculos.vincular(req.user.userId, id, dto);
  }
}

/**
 * Planos vinculados na turma. Ler: quem vê a turma (professor vinculado,
 * coordenação, direção, plataforma e suporte). Desvincular: quem edita o
 * pedagógico dela. Aluno = 403 pelo papel; escopo conferido no serviço.
 */
@Controller('turmas/:turmaId/planos')
@Roles(...papeisCom('turma.ver'))
@SemDadosDeAlunos()
export class PlanosDaTurmaController {
  constructor(private readonly vinculos: PlanosVinculosService) {}

  @Get()
  listar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return this.vinculos.planosDaTurma(req.user.userId, turmaId);
  }

  @Get(':planoId')
  obter(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('planoId', ParseIntPipe) planoId: number,
  ) {
    return this.vinculos.planoNaTurma(req.user.userId, turmaId, planoId);
  }

  @Delete(':planoId')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  @HttpCode(204)
  desvincular(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('planoId', ParseIntPipe) planoId: number,
  ) {
    return this.vinculos.desvincular(req.user.userId, turmaId, planoId);
  }
}
