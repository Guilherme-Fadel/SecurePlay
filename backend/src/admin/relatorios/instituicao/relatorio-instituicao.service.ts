import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdminAuditService } from '../../admin-audit.service';
import { EscopoPainel, num, type Linha } from '../../painel/painel-consultas';
import type { Arquivo } from '../relatorios.service';
import {
  ativosPorMesETurma,
  cadastradosPorMesETurma,
  certificadosPorMesETurma,
  desafiosPorMesETurma,
  eventosPorMesETurma,
  quizzesPorMesETurma,
  tarefasPorMesETurma,
  turmasAtivas,
} from './relatorio-instituicao.consultas';
import {
  nomeDaPlanilha,
  planilhaDoRelatorio,
} from './relatorio-instituicao.planilha';
import {
  janelaDeMeses,
  montarRelatorio,
  type Janela,
  type MesesDoRelatorio,
  type RelatorioInstituicao,
} from './relatorio-instituicao.regras';
import { limitesDoMes } from '../../../relatorios-email/relatorios-email-regras';
import { relatorioBncc } from '../../../conteudo/bncc/bncc-relatorio';
import type { LinhaBncc } from '../../../conteudo/bncc/bncc.regras';

/** Relatório da tela e da planilha: o do e-mail mais a seção "BNCC" (R8). */
export type RelatorioDaEscola = RelatorioInstituicao & { bncc: LinhaBncc[] };

/**
 * Relatório da instituição para a direção (admin da escola) e a plataforma:
 * evolução por mês, comparação entre turmas e engajamento. Só agregados por
 * escola, mês e turma: nenhum nome ou dado individual de aluno.
 */
@Injectable()
export class RelatorioInstituicaoService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly auditoria: AdminAuditService,
  ) {}

  /** Escola do próprio administrador; o id nunca vem da requisição. */
  async empresaDoAdministrador(userId: number): Promise<number> {
    const [row] = await this.dataSource.query<Linha[]>(
      'SELECT empresa_id FROM usuario WHERE id = ?',
      [userId],
    );
    const empresaId = num(row?.empresa_id);
    if (!empresaId)
      throw new NotFoundException(
        'Empresa não encontrada para este administrador',
      );
    return empresaId;
  }

  async relatorio(
    empresaId: number,
    meses: MesesDoRelatorio,
    now = new Date(),
  ): Promise<RelatorioDaEscola> {
    const janela = janelaDeMeses(now, meses);
    const relatorio = await this.montar(empresaId, meses, janela, now);
    const e = new EscopoPainel(this.dataSource, empresaId, now);
    // BNCC: aulas da jornada das turmas ativas; conclusões e quizzes do período
    // (início do mês mais antigo, meia-noite de Brasília, até agora).
    const bncc = await relatorioBncc(this.dataSource, {
      turmaIds: relatorio.turmas.map((t) => t.id),
      alunos: { sql: e.alunos, params: e.p() },
      periodo: { inicio: janela.inicio, fim: now },
    });
    return { ...relatorio, bncc };
  }

  /**
   * Um mês fechado (`YYYY-MM`), para o relatório mensal por e-mail (R7): a
   * janela é só aquele mês e o "agora" das consultas é o último instante dele,
   * então nada do mês seguinte entra. Mesmas regras e agregados da tela.
   */
  async relatorioDoMes(
    empresaId: number,
    mes: string,
  ): Promise<RelatorioInstituicao> {
    const fimDoMes = new Date(limitesDoMes(mes).fim.getTime() - 1);
    return this.montar(empresaId, 1, janelaDeMeses(fimDoMes, 1), fimDoMes);
  }

  private async montar(
    empresaId: number,
    meses: MesesDoRelatorio | 1,
    janela: Janela,
    now: Date,
  ): Promise<RelatorioInstituicao> {
    const [empresa] = await this.dataSource.query<Linha[]>(
      'SELECT id, nome FROM empresa WHERE id = ?',
      [empresaId],
    );
    if (!empresa) throw new NotFoundException('Empresa não encontrada');
    const e = new EscopoPainel(this.dataSource, empresaId, now);
    const [eventos, ativos, quizzes, certificados] = await Promise.all([
      eventosPorMesETurma(e, janela.inicio),
      ativosPorMesETurma(e, janela.inicio),
      quizzesPorMesETurma(e, janela.inicio),
      certificadosPorMesETurma(e, janela.inicio),
    ]);
    const [cadastrados, tarefas, desafios, turmas] = await Promise.all([
      cadastradosPorMesETurma(e, janela.inicio),
      tarefasPorMesETurma(e, janela.inicio),
      desafiosPorMesETurma(e, janela.inicioKey, janela.hojeKey),
      turmasAtivas(e),
    ]);
    return montarRelatorio(
      {
        eventos,
        ativos,
        quizzes,
        certificados,
        cadastrados,
        tarefas,
        desafios,
        turmas,
      },
      janela,
      {
        empresa: {
          id: num(empresa.id),
          nome: typeof empresa.nome === 'string' ? empresa.nome : '',
        },
        meses,
        now,
      },
    );
  }

  /** Planilha do relatório; a exportação fica na auditoria da escola. */
  async planilha(
    empresaId: number,
    atorId: number,
    meses: MesesDoRelatorio,
  ): Promise<Arquivo & { conteudo: string }> {
    const relatorio = await this.relatorio(empresaId, meses);
    await this.auditoria.registrar({
      empresaId,
      atorId,
      acao: 'relatorio.exportado',
      alvoTipo: 'relatorio',
      detalhes: {
        tipo: 'instituicao',
        meses,
        linhas:
          relatorio.porMes.length +
          relatorio.turmas.length +
          relatorio.bncc.length,
        dados_pessoais: false,
      },
    });
    return {
      nome: nomeDaPlanilha(relatorio),
      conteudo: planilhaDoRelatorio(relatorio),
    };
  }
}
