import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { toCsv } from '../../common/utils/csv';
import { AdminAuditService } from '../admin-audit.service';
import type { FiltrosAuditoria } from '../admin-audit.service';

type Linha = Record<string, unknown>;
const LIMITE = 20000;

export interface Arquivo {
  nome: string;
  conteudo: string;
}

/** Exportações em CSV. Cada uma é registrada na auditoria da empresa, com quem pediu e o que saiu. */
@Injectable()
export class RelatoriosService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly auditoria: AdminAuditService,
  ) {}

  private async registrar(
    empresaId: number,
    atorId: number,
    tipo: string,
    linhas: number,
    dadosPessoais: boolean,
  ) {
    await this.auditoria.registrar({
      empresaId,
      atorId,
      acao: 'relatorio.exportado',
      alvoTipo: 'relatorio',
      detalhes: { tipo, linhas, dados_pessoais: dadosPessoais },
    });
  }

  private hoje() {
    return new Date().toISOString().slice(0, 10);
  }

  /** Usuários da empresa. Sem `dadosPessoais`: apelido, perfil, turma e uso, sem nome, e-mail ou usuário. */
  async usuarios(
    empresaId: number,
    atorId: number,
    dadosPessoais: boolean,
  ): Promise<Arquivo> {
    const linhas = await this.dataSource.query<Linha[]>(
      `SELECT u.id, u.name, u.nickname, u.username, u.email, u.role, u.active, u.last_login_at,
              u.last_seen_at, u.consentimento_status, t.nome AS turma
         FROM usuario u
         LEFT JOIN turma_aluno ta ON ta.usuario_id = u.id
         LEFT JOIN turma t ON t.id = ta.turma_id
        WHERE u.empresa_id = ? AND u.anonimizado_em IS NULL
        ORDER BY u.id LIMIT ?`,
      [empresaId, LIMITE],
    );
    const cabecalho = [
      'ID',
      'Apelido',
      ...(dadosPessoais ? ['Nome', 'Usuário', 'E-mail'] : []),
      'Perfil',
      'Turma',
      'Ativo',
      'Último login',
      'Último uso',
      'Consentimento do responsável',
    ];
    const dados = linhas.map((u) => [
      u.id,
      u.nickname,
      ...(dadosPessoais ? [u.name, u.username, u.email] : []),
      u.role,
      u.turma,
      u.active ? 'sim' : 'não',
      u.last_login_at,
      u.last_seen_at,
      u.consentimento_status,
    ]);
    await this.registrar(
      empresaId,
      atorId,
      'usuarios',
      dados.length,
      dadosPessoais,
    );
    return {
      nome: `usuarios-${this.hoje()}.csv`,
      conteudo: toCsv(cabecalho, dados),
    };
  }

  async auditoriaDaEmpresa(
    empresaId: number,
    atorId: number,
    filtros: FiltrosAuditoria,
  ): Promise<Arquivo> {
    const eventos = await this.auditoria.listarParaExportar(empresaId, filtros);
    const dados = eventos.map((e) => [
      e.created_at,
      e.acao,
      e.ator?.name ?? '',
      e.ator?.email ?? '',
      e.alvo_tipo,
      e.alvo_id,
      e.detalhes,
    ]);
    await this.registrar(empresaId, atorId, 'auditoria', dados.length, true);
    return {
      nome: `auditoria-${this.hoje()}.csv`,
      conteudo: toCsv(
        [
          'Quando',
          'Ação',
          'Quem',
          'E-mail de quem',
          'Alvo',
          'ID do alvo',
          'Detalhes',
        ],
        dados,
      ),
    };
  }

  async turma(
    empresaId: number,
    atorId: number,
    relatorio: {
      turma: { id: number; nome: string };
      cabecalho: string[];
      linhas: unknown[][];
    },
    dadosPessoais: boolean,
  ): Promise<Arquivo> {
    await this.registrar(
      empresaId,
      atorId,
      `turma:${relatorio.turma.id}`,
      relatorio.linhas.length,
      dadosPessoais,
    );
    const nome = relatorio.turma.nome
      .normalize('NFD')
      .replace(/[^\w]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase();
    return {
      nome: `turma-${nome || relatorio.turma.id}-${this.hoje()}.csv`,
      conteudo: toCsv(relatorio.cabecalho, relatorio.linhas),
    };
  }
}
