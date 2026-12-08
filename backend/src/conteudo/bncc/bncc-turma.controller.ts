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
import { BnccTurmaService } from './bncc-turma.service';
import { ListarHabilidadesDto } from './bncc.dto';

type AtorRequest = { user: { userId: number } };

/**
 * Seção "BNCC" da turma (R8): professor vinculado, coordenação, direção,
 * plataforma e suporte (só leitura). Só agregados, sem nomes de alunos.
 */
@Controller('turmas/:turmaId/bncc')
@Roles(...papeisCom('turma.ver'))
export class BnccTurmaController {
  constructor(private readonly bncc: BnccTurmaService) {}

  /**
   * Catálogo (só habilidades ativas) para quem adapta o plano de aula da turma
   * (P6): professor vinculado, coordenação, direção e plataforma.
   */
  @Get('catalogo')
  @Roles(...papeisCom('turma.editar_pedagogico'))
  @SemDadosDeAlunos()
  catalogo(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Query() filtros: ListarHabilidadesDto,
  ) {
    return this.bncc.catalogo(req.user.userId, turmaId, filtros);
  }

  @Get()
  @SemDadosDeAlunos()
  relatorio(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return this.bncc.daTurma(req.user.userId, turmaId);
  }
}
