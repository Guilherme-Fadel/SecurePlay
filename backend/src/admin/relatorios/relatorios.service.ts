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

  /** Registra a exportação na auditoria de cada empresa que teve linhas no arquivo. */
  private async registrarPorEmpresa(
    empresaId: number | null,
    atorId: number,
    tipo: string,
    empresas: number[],
    dadosPessoais: boolean,
  ) {
    if (empresaId !== null) {
      await this.registrar(
        empresaId,
        atorId,
        tipo,
        empresas.length,
        dadosPessoais,
      );
      return;
    }
    const contagem = new Map<number, number>();
    for (const id of empresas) contagem.set(id, (contagem.get(id) ?? 0) + 1);
    for (const [id, linhas] of contagem)
      await this.registrar(id, atorId, tipo, linhas, dadosPessoais);
  }

  private async nomesDasEmpresas(ids: number[]) {
    const unicos = [...new Set(ids)];
    if (!unicos.length) return new Map<number, string>();
    const linhas = await this.dataSource.query<Linha[]>(
      'SELECT id, nome FROM empresa WHERE id IN (?)',
      [unicos],
    );
    return new Map(linhas.map((l) => [Number(l.id), String(l.nome)]));
  }

  private hoje() {
    return new Date().toISOString().slice(0, 10);
  }

  /** Usuários da empresa. Sem `dadosPessoais`: apelido, perfil, turma e uso, sem nome, e-mail ou usuário. */
  async usuarios(
    empresaId: number | null,
    atorId: number,
    dadosPessoais: boolean,
  ): Promise<Arquivo> {
    const linhas = await this.dataSource.query<Linha[]>(
      `SELECT u.id, u.empresa_id, em.nome AS empresa, u.name, u.nickname, u.username, u.email, u.role, u.active, u.last_login_at,
              u.last_seen_at, u.consentimento_status,
              (SELECT GROUP_CONCAT(t.nome ORDER BY t.nome SEPARATOR ', ')
                 FROM turma_aluno ta JOIN turma t ON t.id = ta.turma_id
                WHERE ta.usuario_id = u.id) AS turma
         FROM usuario u
         LEFT JOIN empresa em ON em.id = u.empresa_id
        WHERE (? IS NULL OR u.empresa_id = ?) AND u.empresa_id IS NOT NULL
          AND u.anonimizado_em IS NULL
        ORDER BY u.empresa_id, u.id LIMIT ?`,
      [empresaId, empresaId, LIMITE],
    );
    const cabecalho = [
      ...(empresaId === null ? ['Empresa'] : []),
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
      ...(empresaId === null ? [u.empresa] : []),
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
    await this.registrarPorEmpresa(
      empresaId,
      atorId,
      'usuarios',
      linhas.map((u) => Number(u.empresa_id)),
      dadosPessoais,
    );
    return {
      nome: `usuarios-${this.hoje()}.csv`,
      conteudo: toCsv(cabecalho, dados),
    };
  }

  async auditoriaDaEmpresa(
    empresaId: number | null,
    atorId: number,
    filtros: FiltrosAuditoria,
  ): Promise<Arquivo> {
    const eventos = await this.auditoria.listarParaExportar(empresaId, filtros);
    const empresas =
      empresaId === null
        ? await this.nomesDasEmpresas(eventos.map((e) => e.empresa_id))
        : null;
    const dados = eventos.map((e) => [
      ...(empresas
        ? [empresas.get(e.empresa_id) ?? `Empresa ${e.empresa_id}`]
        : []),
      e.created_at,
      e.acao,
      e.ator?.name ?? '',
      e.ator?.email ?? '',
      e.alvo_tipo,
      e.alvo_id,
      e.detalhes,
    ]);
    await this.registrarPorEmpresa(
      empresaId,
      atorId,
      'auditoria',
      eventos.map((e) => e.empresa_id),
      true,
    );
    return {
      nome: `auditoria-${this.hoje()}.csv`,
      conteudo: toCsv(
        [
          ...(empresas ? ['Empresa'] : []),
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
