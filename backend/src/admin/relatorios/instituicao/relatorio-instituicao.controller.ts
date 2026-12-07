import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Request,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { Roles } from '../../../auth/roles.decorator';
import { papeisCom, SemDadosDeAlunos } from '../../../auth/permissoes';
import { enviar } from '../relatorios.controller';
import { RelatorioInstituicaoService } from './relatorio-instituicao.service';
import { mesesDoRelatorio } from './relatorio-instituicao.regras';

type Req = { user: { userId: number } };
/** Consultas agregadas de até 12 meses: limite modesto por pessoa. */
const LIMITE = { short: { limit: 10, ttl: 60000 } };

/**
 * Relatório da instituição (`?meses=3|6|12`, padrão 6). Direção e coordenação
 * da escola pela própria conta; plataforma (e suporte, só leitura) escolhendo a
 * escola. Professor não acessa: ele tem os relatórios da turma. A planilha só
 * tem agregados, sem dado pessoal.
 */
@Controller()
export class RelatorioInstituicaoController {
  constructor(private readonly relatorios: RelatorioInstituicaoService) {}

  @Get('admin/empresa/relatorio-instituicao')
  @Roles(...papeisCom('escola.relatorios'))
  @Throttle(LIMITE)
  async daEscola(@Request() req: Req, @Query('meses') meses?: string) {
    const empresaId = await this.relatorios.empresaDoAdministrador(
      req.user.userId,
    );
    return this.relatorios.relatorio(empresaId, mesesDoRelatorio(meses));
  }

  @Get('admin/empresa/relatorio-instituicao/csv')
  @Roles(...papeisCom('escola.relatorios'))
  @Throttle(LIMITE)
  async planilhaDaEscola(
    @Request() req: Req,
    @Query('meses') meses: string | undefined,
    @Res() resposta: FastifyReply,
  ) {
    const empresaId = await this.relatorios.empresaDoAdministrador(
      req.user.userId,
    );
    enviar(
      resposta,
      await this.relatorios.planilha(
        empresaId,
        req.user.userId,
        mesesDoRelatorio(meses),
      ),
    );
  }

  @Get('platform/admin/empresas/:empresaId/relatorio-instituicao')
  @Roles(...papeisCom('plataforma.ler'))
  @SemDadosDeAlunos()
  @Throttle(LIMITE)
  daEmpresa(
    @Param('empresaId', ParseIntPipe) empresaId: number,
    @Query('meses') meses?: string,
  ) {
    return this.relatorios.relatorio(empresaId, mesesDoRelatorio(meses));
  }

  @Get('platform/admin/empresas/:empresaId/relatorio-instituicao/csv')
  @Roles(...papeisCom('plataforma.ler'))
  @SemDadosDeAlunos()
  @Throttle(LIMITE)
  async planilhaDaEmpresa(
    @Request() req: Req,
    @Param('empresaId', ParseIntPipe) empresaId: number,
    @Query('meses') meses: string | undefined,
    @Res() resposta: FastifyReply,
  ) {
    enviar(
      resposta,
      await this.relatorios.planilha(
        empresaId,
        req.user.userId,
        mesesDoRelatorio(meses),
      ),
    );
  }
}
