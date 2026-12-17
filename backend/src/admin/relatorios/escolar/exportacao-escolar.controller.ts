import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Request,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { Roles } from '../../../auth/roles.decorator';
import { papeisCom } from '../../../auth/permissoes';
import { enviar } from '../relatorios.controller';
import { formatoEscolar } from './exportacao-escolar.regras';
import { ExportacaoEscolarService } from './exportacao-escolar.service';

type Req = { user: { userId: number }; query: Record<string, unknown> };
/** Parâmetro repetido chega como lista: só vale texto simples. */
const texto = (valor: unknown) =>
  typeof valor === 'string' ? valor : undefined;

/**
 * R9: planilhas da turma para o sistema da escola. Professor vinculado,
 * direção, coordenação e plataforma (`turma.exportar`); suporte e aluno = 403;
 * turma fora do escopo = 404 (no service).
 */
@Controller()
export class ExportacaoEscolarController {
  constructor(private readonly exportacao: ExportacaoEscolarService) {}

  /** `:formato` = `classroom`, `moodle` ou `frequencia`; ver `ConsultaExportacao`. */
  @Get('turmas/:turmaId/exportar/:formato')
  @Roles(...papeisCom('turma.exportar'))
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async exportar(
    @Request() req: Req,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Param('formato') formato: string,
    @Res() resposta: FastifyReply,
  ) {
    const valido = formatoEscolar(formato);
    const consulta = req.query ?? {};
    enviar(
      resposta,
      await this.exportacao.exportar(req.user.userId, turmaId, valido, {
        periodo: texto(consulta.periodo),
        de: texto(consulta.de),
        ate: texto(consulta.ate),
        separador: texto(consulta.separador),
        agrupar: texto(consulta.agrupar),
        arquivo: texto(consulta.formato),
      }),
    );
  }
}
