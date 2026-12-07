import {
  Body,
  Controller,
  Param,
  ParseIntPipe,
  Put,
  Request,
} from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { Role } from '../auth/roles.enum';
import { NiveisJogosDto } from './dto/salvar-turma.dto';
import { TurmaJogosService } from './turma-jogos.service';

type AtorRequest = { user: { userId: number } };

/** Nível dos jogos da turma: professores vinculados, admin da escola e plataforma (escopo no service). */
@Controller('turmas')
@Roles(Role.ADMIN, Role.TEACHER, Role.PLATFORM_ADMIN)
export class TurmaJogosController {
  constructor(private readonly jogos: TurmaJogosService) {}

  @Put(':turmaId/jogos/nivel')
  definirNiveis(
    @Request() req: AtorRequest,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Body() dto: NiveisJogosDto,
  ) {
    return this.jogos.definirNiveis(req.user.userId, turmaId, dto);
  }
}
