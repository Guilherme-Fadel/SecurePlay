import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { toCsv } from '../../common/utils/csv';
import {
  pdfDeTabela,
  type FormatoExportacao,
  type TabelaPdf,
} from '../../common/pdf/pdf-tabela';
import { AdminAuditService } from '../admin-audit.service';
import type { FiltrosAuditoria } from '../admin-audit.service';

type Linha = Record<string, unknown>;
const LIMITE = 20000;

export interface Arquivo {
  nome: string;
  conteudo: string | Buffer;
}

/** Mesmas linhas em CSV (planilha) ou PDF (impressão); `nome` vem sem extensão. */
export async function arquivoDe(
  formato: FormatoExportacao,
  nome: string,
  tabela: TabelaPdf,
  csv?: () => string,
): Promise<Arquivo> {
  if (formato === 'pdf')
    return { nome: `${nome}.pdf`, conteudo: await pdfDeTabela(tabela) };
  return {
    nome: `${nome}.csv`,
    conteudo: csv ? csv() : toCsv(tabela.cabecalho, tabela.linhas),
  };
}

const PERFIS: Record<string, string> = {
  user: 'Aluno',
  teacher: 'Professor',
  coordinator: 'Coordenação',
  admin: 'Direção',
  platform_admin: 'Plataforma',
  support: 'Suporte',
};
const CONSENTIMENTO: Record<string, string> = {
  pendente: 'Pendente',
  confirmado: 'Confirmado',
  revogado: 'Revogado',
  nao_exigido: 'Não exigido',
};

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
    formato: FormatoExportacao = 'csv',
  ) {
    await this.auditoria.registrar({
      empresaId,
      atorId,
      acao: 'relatorio.exportado',
      alvoTipo: 'relatorio',
      detalhes: { tipo, linhas, dados_pessoais: dadosPessoais, formato },
    });
  }

  /** Registra a exportação na auditoria de cada empresa que teve linhas no arquivo. */
  private async registrarPorEmpresa(
    empresaId: number | null,
    atorId: number,
    tipo: string,
    empresas: number[],
    dadosPessoais: boolean,
    formato: FormatoExportacao,
  ) {
    if (empresaId !== null) {
      await this.registrar(
        empresaId,
        atorId,
        tipo,
        empresas.length,
        dadosPessoais,
        formato,
      );
      return;
    }
    const contagem = new Map<number, number>();
    for (const id of empresas) contagem.set(id, (contagem.get(id) ?? 0) + 1);
    for (const [id, linhas] of contagem)
      await this.registrar(id, atorId, tipo, linhas, dadosPessoais, formato);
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

  /** Nome da escola para o topo do PDF (o CSV não precisa: evita a consulta). */
  private async nomeDaEmpresa(
    empresaId: number | null,
    formato: FormatoExportacao,
  ) {
    if (formato !== 'pdf') return '';
    if (empresaId === null) return 'Todas as empresas';
    return (
      (await this.nomesDasEmpresas([empresaId])).get(empresaId) ??
      `Empresa ${empresaId}`
    );
  }

  /** Usuários da empresa. Sem `dadosPessoais`: apelido, perfil, turma e uso, sem nome, e-mail ou usuário. */
  async usuarios(
    empresaId: number | null,
    atorId: number,
    dadosPessoais: boolean,
    formato: FormatoExportacao = 'csv',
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
    const pdf = formato === 'pdf';
    const rotulo = (mapa: Record<string, string>, valor: unknown) =>
      pdf && typeof valor === 'string' ? (mapa[valor] ?? valor) : valor;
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
      pdf ? 'Consentimento' : 'Consentimento do responsável',
    ];
    const dados = linhas.map((u) => [
      ...(empresaId === null ? [u.empresa] : []),
      u.id,
      u.nickname,
      ...(dadosPessoais ? [u.name, u.username, u.email] : []),
      rotulo(PERFIS, u.role),
      u.turma,
      u.active ? 'sim' : 'não',
      u.last_login_at,
      u.last_seen_at,
      rotulo(CONSENTIMENTO, u.consentimento_status),
    ]);
    await this.registrarPorEmpresa(
      empresaId,
      atorId,
      'usuarios',
      linhas.map((u) => Number(u.empresa_id)),
      dadosPessoais,
      formato,
    );
    return arquivoDe(formato, `usuarios-${this.hoje()}`, {
      titulo: 'Usuários',
      contexto: [
        await this.nomeDaEmpresa(empresaId, formato),
        dadosPessoais
          ? 'Com nomes e e-mails. Documento com dados pessoais: guarde e descarte com cuidado.'
          : 'Sem nomes e e-mails (só apelidos).',
      ],
      cabecalho,
      linhas: dados,
    });
  }

  async auditoriaDaEmpresa(
    empresaId: number | null,
    atorId: number,
    filtros: FiltrosAuditoria,
    formato: FormatoExportacao = 'csv',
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
      formato,
    );
    const dataBr = (dia?: string) =>
      dia && /^\d{4}-\d{2}-\d{2}$/.test(dia)
        ? dia.split('-').reverse().join('/')
        : null;
    const de = dataBr(filtros.de);
    const ate = dataBr(filtros.ate);
    const filtrosUsados = [
      typeof filtros.acao === 'string' && filtros.acao
        ? `Ação: ${filtros.acao}`
        : '',
      typeof filtros.pessoa === 'string' && filtros.pessoa
        ? `Pessoa: ${filtros.pessoa}`
        : '',
      de && ate
        ? `De ${de} a ${ate}`
        : de
          ? `A partir de ${de}`
          : ate
            ? `Até ${ate}`
            : '',
    ].filter(Boolean);
    return arquivoDe(formato, `auditoria-${this.hoje()}`, {
      titulo: 'Eventos de auditoria',
      contexto: [
        await this.nomeDaEmpresa(empresaId, formato),
        filtrosUsados.length ? filtrosUsados.join(' · ') : 'Sem filtros',
      ],
      cabecalho: [
        ...(empresas ? ['Empresa'] : []),
        'Quando',
        'Ação',
        'Quem',
        'E-mail de quem',
        'Alvo',
        'ID do alvo',
        'Detalhes',
      ],
      linhas: dados,
    });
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
    formato: FormatoExportacao = 'csv',
  ): Promise<Arquivo> {
    await this.registrar(
      empresaId,
      atorId,
      `turma:${relatorio.turma.id}`,
      relatorio.linhas.length,
      dadosPessoais,
      formato,
    );
    const nome = relatorio.turma.nome
      .normalize('NFD')
      .replace(/[^\w]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase();
    return arquivoDe(
      formato,
      `turma-${nome || relatorio.turma.id}-${this.hoje()}`,
      {
        titulo: `Turma ${relatorio.turma.nome}`,
        contexto: [
          await this.nomeDaEmpresa(empresaId, formato),
          dadosPessoais
            ? 'Alunos com apelido e nome.'
            : 'Alunos só pelo apelido.',
        ],
        cabecalho: relatorio.cabecalho,
        linhas: relatorio.linhas,
      },
    );
  }
}
