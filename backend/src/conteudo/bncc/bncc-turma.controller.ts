import { Controller, Get, Param, ParseIntPipe, Request } from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom, SemDadosDeAlunos } from '../../auth/permissoes';
import { BnccTurmaService } from './bncc-turma.service';

type AtorRequest = { user: { userId: number } };

/**
 * Seção "BNCC" da turma (R8): professor vinculado, coordenação, direção,
 * plataforma e suporte (só leitura). Só agregados, sem nomes de alunos.
 */
@Controller('turmas/:turmaId/bncc')
@Roles(...papeisCom('turma.ver'))
export class BnccTurmaController {
  constructor(private readonly bncc: BnccTurmaService) {}

  @Get()
  @SemDadosDeAlunos()
  relatorio(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
  ) {
    return this.bncc.daTurma(req.user.userId, turmaId);
  }
}
