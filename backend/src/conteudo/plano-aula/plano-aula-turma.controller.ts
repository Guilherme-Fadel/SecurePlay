import { Controller, Get, Param, ParseIntPipe, Request } from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom, SemDadosDeAlunos } from '../../auth/permissoes';
import { PlanoAulaTurmaService } from './plano-aula-turma.service';

type AtorRequest = { user: { userId: number } };

/**
 * Plano de aula publicado na turma (P6): professor vinculado, coordenação,
 * direção, plataforma e suporte (só leitura). Aluno = 403 pelo papel; o
 * escopo da turma é conferido no serviço. Sem dado de aluno na resposta.
 */
@Controller('turmas/:turmaId/planos-aula')
@Roles(...papeisCom('turma.ver'))
export class PlanoAulaTurmaController {
  constructor(private readonly planos: PlanoAulaTurmaService) {}

  @Get()
  @SemDadosDeAlunos()
  listar(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return this.planos.planosDaTurma(req.user.userId, turmaId);
  }

  @Get(':moduloId')
  @SemDadosDeAlunos()
  obter(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('moduloId', ParseIntPipe) moduloId: number,
  ) {
    return this.planos.planoDaTurma(req.user.userId, turmaId, moduloId);
  }
}
