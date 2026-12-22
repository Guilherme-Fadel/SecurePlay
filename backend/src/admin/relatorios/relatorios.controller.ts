import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  type PipeTransform,
  Query,
  Request,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { Roles } from '../../auth/roles.decorator';
import { papeisCom } from '../../auth/permissoes';
import { Role } from '../../auth/roles.enum';
import { TurmaAcessoService } from '../../turma/turma-acesso.service';
import { TurmaPainelService } from '../professor/turma-painel.service';
import { RelatoriosService, type Arquivo } from './relatorios.service';
import type { FiltrosAuditoria } from '../admin-audit.service';
import { LgpdService } from '../lgpd/lgpd.service';
import { formatoDeExportacao } from '../../common/pdf/pdf-tabela';

type Req = { user: { userId: number } };
/** `todas` vira null (todas as empresas); qualquer outro valor precisa ser um id inteiro positivo. */
const ParseEmpresaOuTodas = new (class implements PipeTransform<
  string,
  number | null
> {
  transform(valor: string) {
    if (valor === 'todas') return null;
    const id = Number(valor);
    if (!/^[1-9]\d*$/.test(valor) || !Number.isSafeInteger(id))
      throw new BadRequestException('Empresa inválida');
    return id;
  }
})();
const sim = (valor?: string) => valor === '1' || valor === 'true';

/** Envia o CSV ou PDF como anexo, sem cache. */
export function enviar(resposta: FastifyReply, arquivo: Arquivo) {
  void resposta
    .header(
      'Content-Type',
      arquivo.nome.endsWith('.pdf')
        ? 'application/pdf'
        : 'text/csv; charset=utf-8',
    )
    .header('Content-Disposition', `attachment; filename="${arquivo.nome}"`)
    .header('Cache-Control', 'no-store')
    .send(arquivo.conteudo);
}

@Controller()
export class RelatoriosController {
  constructor(
    private readonly relatorios: RelatoriosService,
    private readonly painel: TurmaPainelService,
    private readonly acesso: TurmaAcessoService,
    private readonly lgpd: LgpdService,
  ) {}

  /** Usuários da própria escola. */
  @Get('admin/empresa/usuarios/exportar')
  @Roles(Role.ADMIN)
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async usuariosDaEscola(
    @Request() req: Req,
    @Query('dadosPessoais') dados: string | undefined,
    @Query('formato') formato: string | undefined,
    @Res() resposta: FastifyReply,
  ) {
    const empresaId = await this.lgpd.empresaDoAdministrador(req.user.userId);
    enviar(
      resposta,
      await this.relatorios.usuarios(
        empresaId,
        req.user.userId,
        sim(dados),
        formatoDeExportacao(formato),
      ),
    );
  }

  /** Plataforma: uma empresa (`:empresaId`) ou todas (`todas`). */
  @Get('platform/admin/empresas/:empresaId/usuarios/exportar')
  @Roles(Role.PLATFORM_ADMIN)
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async usuariosDaEmpresa(
    @Request() req: Req,
    @Param('empresaId', ParseEmpresaOuTodas) empresaId: number | null,
    @Query('dadosPessoais') dados: string | undefined,
    @Query('formato') formato: string | undefined,
    @Res() resposta: FastifyReply,
  ) {
    enviar(
      resposta,
      await this.relatorios.usuarios(
        empresaId,
        req.user.userId,
        sim(dados),
        formatoDeExportacao(formato),
      ),
    );
  }

  @Get('platform/admin/empresas/:empresaId/auditoria/eventos/exportar')
  @Roles(Role.PLATFORM_ADMIN)
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async auditoria(
    @Request() req: Req,
    @Param('empresaId', ParseEmpresaOuTodas) empresaId: number | null,
    @Query() consulta: FiltrosAuditoria & { formato?: string },
    @Res() resposta: FastifyReply,
  ) {
    const { formato, ...filtros } = consulta;
    enviar(
      resposta,
      await this.relatorios.auditoriaDaEmpresa(
        empresaId,
        req.user.userId,
        filtros,
        formatoDeExportacao(formato),
      ),
    );
  }

  /** Alunos de uma turma, para o professor responsável, a escola ou a plataforma. */
  @Get('turmas/:turmaId/exportar')
  @Roles(...papeisCom('turma.exportar'))
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async turma(
    @Request() req: Req,
    @Param('turmaId', ParseIntPipe) turmaId: number,
    @Query('dadosPessoais') dados: string | undefined,
    @Query('formato') formato: string | undefined,
    @Res() resposta: FastifyReply,
  ) {
    const tipo = formatoDeExportacao(formato);
    const relatorio = await this.painel.relatorioDaTurma(
      req.user.userId,
      turmaId,
      sim(dados),
    );
    enviar(
      resposta,
      await this.relatorios.turma(
        relatorio.turma.empresa_id,
        req.user.userId,
        relatorio,
        sim(dados),
        tipo,
      ),
    );
  }
}
