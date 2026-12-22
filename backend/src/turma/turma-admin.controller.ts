import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Request,
} from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { type Capacidade, papeisCom, pode } from '../auth/permissoes';
import { TurmaService } from './turma.service';
import { TurmaAcessoService } from './turma-acesso.service';
import { SalvarTurmaDto } from './dto/salvar-turma.dto';
import { ListarTurmasDto, PaginacaoDto } from './dto/listar-turmas.dto';
import { VincularProfessorDto } from './dto/vincular-professor.dto';
import { AdicionarAlunosDto } from './dto/adicionar-alunos.dto';

type AdminRequest = { user: { userId: number } };

/**
 * Turmas da escola; a empresa vem do banco, nunca do corpo ou da URL. Direção e
 * coordenação leem; só a direção cria, edita, arquiva e vincula pessoas.
 */
@Controller('admin/empresa/turmas')
@Roles(...papeisCom('escola.ver_turmas'))
export class TurmaAdminController {
  constructor(
    private readonly turmas: TurmaService,
    private readonly acesso: TurmaAcessoService,
  ) {}

  private async escola(
    req: AdminRequest,
    capacidade: Capacidade = 'escola.gerir',
  ) {
    const ator = await this.acesso.carregarAtor(req.user.userId);
    if (!pode(ator, capacidade) || !ator.empresa_id)
      throw new ForbiddenException('Empresa inválida');
    return { atorId: ator.id, empresaId: ator.empresa_id };
  }

  @Get()
  async listar(
    @Request() req: AdminRequest,
    @Query() filtros: ListarTurmasDto,
  ) {
    const { empresaId } = await this.escola(req, 'escola.ver_turmas');
    return this.turmas.listar(empresaId, filtros);
  }

  @Post()
  @Roles(...papeisCom('escola.gerir'))
  async criar(@Request() req: AdminRequest, @Body() dto: SalvarTurmaDto) {
    const { atorId, empresaId } = await this.escola(req);
    return this.turmas.criar(atorId, empresaId, dto);
  }

  @Put(':turmaId')
  @Roles(...papeisCom('escola.gerir'))
  async atualizar(
    @Request() req: AdminRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: SalvarTurmaDto,
  ) {
    const { atorId, empresaId } = await this.escola(req);
    return this.turmas.atualizar(atorId, empresaId, turmaId, dto);
  }

  @Post(':turmaId/arquivar')
  @Roles(...papeisCom('escola.gerir'))
  async arquivar(
    @Request() req: AdminRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    const { atorId, empresaId } = await this.escola(req);
    return this.turmas.arquivar(atorId, empresaId, turmaId);
  }

  @Post(':turmaId/reativar')
  @Roles(...papeisCom('escola.gerir'))
  async reativar(
    @Request() req: AdminRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    const { atorId, empresaId } = await this.escola(req);
    return this.turmas.reativar(atorId, empresaId, turmaId);
  }

  @Get(':turmaId/professores')
  async professores(
    @Request() req: AdminRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    const { empresaId } = await this.escola(req, 'escola.ver_turmas');
    return this.turmas.listarProfessores(empresaId, turmaId);
  }

  @Post(':turmaId/professores')
  @Roles(...papeisCom('escola.gerir'))
  async vincularProfessor(
    @Request() req: AdminRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: VincularProfessorDto,
  ) {
    const { atorId, empresaId } = await this.escola(req);
    await this.turmas.vincularProfessor(
      atorId,
      empresaId,
      turmaId,
      dto.usuario_id,
    );
    return { sucesso: true };
  }

  @Delete(':turmaId/professores/:usuarioId')
  @Roles(...papeisCom('escola.gerir'))
  async desvincularProfessor(
    @Request() req: AdminRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
  ) {
    const { atorId, empresaId } = await this.escola(req);
    await this.turmas.desvincularProfessor(
      atorId,
      empresaId,
      turmaId,
      usuarioId,
    );
    return { sucesso: true };
  }

  @Get(':turmaId/alunos')
  async alunos(
    @Request() req: AdminRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Query() filtros: PaginacaoDto,
  ) {
    const { empresaId } = await this.escola(req, 'escola.ver_turmas');
    return this.turmas.listarAlunos(empresaId, turmaId, filtros);
  }

  @Post(':turmaId/alunos')
  @Roles(...papeisCom('escola.gerir'))
  async adicionarAlunos(
    @Request() req: AdminRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: AdicionarAlunosDto,
  ) {
    const { atorId, empresaId } = await this.escola(req);
    return this.turmas.adicionarAlunos(
      atorId,
      empresaId,
      turmaId,
      dto.usuario_ids,
    );
  }

  @Delete(':turmaId/alunos/:usuarioId')
  @Roles(...papeisCom('escola.gerir'))
  async removerAluno(
    @Request() req: AdminRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
  ) {
    const { atorId, empresaId } = await this.escola(req);
    await this.turmas.removerAluno(atorId, empresaId, turmaId, usuarioId);
    return { sucesso: true };
  }
}
