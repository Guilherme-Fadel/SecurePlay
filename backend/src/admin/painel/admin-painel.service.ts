import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { getLocalDateKey } from '../../common/utils/date.utils';
import {
  DIA_MS,
  EscopoPainel,
  alunosAtivos,
  contarAlunos,
  convitesVencendo,
  destaquesPorXp,
  engajamento,
  eventosPorDiaETipo,
  num,
  partidasPorJogo,
  progressoPorModulo,
  type Linha,
} from './painel-consultas';
import {
  alunosParaAcompanhar,
  alunosSemTurma,
  instituicoesMaisAtivas,
  turmasDaInstituicao,
  turmasSemProfessor,
} from './painel-gestao';

export type PainelPeriodo = 7 | 30;

export function periodoDoPainel(valor?: string): PainelPeriodo {
  return Number(valor) === 30 ? 30 : 7;
}

type Janela = 'atual' | 'anterior';
type Kpi = 'alunosAtivos' | 'aulas' | 'missoes' | 'partidas' | 'modulos' | 'xp';
type PontoDaSerie = {
  dia: string;
  aulas: number;
  missoes: number;
  partidas: number;
  alunos: number;
};

const TIPOS: Record<string, Exclude<Kpi, 'alunosAtivos' | 'xp'>> = {
  aula: 'aulas',
  challenge: 'missoes',
  arcade: 'partidas',
  module: 'modulos',
};

/** Meia-noite (Brasília) de `offset` dias antes de hoje. */
function inicioDoDia(now: Date, offset: number): Date {
  const start = new Date(`${getLocalDateKey(now)}T00:00:00-03:00`);
  return new Date(start.getTime() - offset * DIA_MS);
}

/** Série diária e comparação com o período anterior a partir das linhas agregadas. */
export function montarAtividade(
  porDia: Linha[],
  ativos: Linha[],
  inicio: Date,
  dias: number,
) {
  const inicioKey = getLocalDateKey(inicio);
  const kpis = Object.fromEntries(
    (
      ['alunosAtivos', 'aulas', 'missoes', 'partidas', 'modulos', 'xp'] as const
    ).map((kpi) => [kpi, { atual: 0, anterior: 0 }]),
  ) as Record<Kpi, Record<Janela, number>>;
  const serie: PontoDaSerie[] = Array.from({ length: dias }, (_, index) => ({
    // Meio-dia evita cruzar a data local por arredondamento.
    dia: getLocalDateKey(
      new Date(inicio.getTime() + index * DIA_MS + DIA_MS / 2),
    ),
    aulas: 0,
    missoes: 0,
    partidas: 0,
    alunos: 0,
  }));
  const ponto = new Map(serie.map((item) => [item.dia, item]));

  for (const row of porDia) {
    const dia = String(row.dia).slice(0, 10);
    const janela: Janela = dia >= inicioKey ? 'atual' : 'anterior';
    kpis.xp[janela] += num(row.xp);
    const chave = TIPOS[String(row.tipo)];
    if (!chave) continue;
    kpis[chave][janela] += num(row.total);
    const alvo = ponto.get(dia);
    if (alvo && chave !== 'modulos') alvo[chave] += num(row.total);
  }
  for (const row of ativos) {
    const dia = String(row.dia);
    if (dia === 'atual' || dia === 'anterior')
      kpis.alunosAtivos[dia] = num(row.alunos);
    else {
      const alvo = ponto.get(dia.slice(0, 10));
      if (alvo) alvo.alunos = num(row.alunos);
    }
  }
  return { kpis, serie, inicio: inicioKey };
}

/**
 * Painel da Visão geral: leituras agregadas, somente leitura, sobre o que o
 * sistema já registra. Escopo: alunos com acesso ativo de uma instituição ou
 * da plataforma inteira. Nenhuma tabela nova.
 */
@Injectable()
export class AdminPainelService {
  constructor(@Inject('DATA_SOURCE') private readonly dataSource: DataSource) {}

  async painelDoAdministrador(userId: number, dias: PainelPeriodo) {
    const [row] = await this.dataSource.query<Linha[]>(
      'SELECT empresa_id FROM usuario WHERE id = ?',
      [userId],
    );
    const empresaId = num(row?.empresa_id);
    if (!empresaId) {
      throw new NotFoundException(
        'Empresa não encontrada para este administrador',
      );
    }
    return this.painel(empresaId, dias);
  }

  async painelDaEmpresa(empresaId: number, dias: PainelPeriodo) {
    const rows = await this.dataSource.query<Linha[]>(
      'SELECT id FROM empresa WHERE id = ?',
      [empresaId],
    );
    if (!rows.length) throw new NotFoundException('Empresa não encontrada');
    return this.painel(empresaId, dias);
  }

  painelDaPlataforma(dias: PainelPeriodo) {
    return this.painel(undefined, dias);
  }

  private async painel(empresaId: number | undefined, dias: PainelPeriodo) {
    const e = new EscopoPainel(this.dataSource, empresaId, new Date());
    const inicio = inicioDoDia(e.now, dias - 1);
    const inicioAnterior = new Date(inicio.getTime() - dias * DIA_MS);
    const instituicao = !e.plataforma;

    const [alunos, porDia, ativos, engaj, modulos, destaques, jogos, convites] =
      await Promise.all([
        contarAlunos(e),
        eventosPorDiaETipo(e, inicioAnterior),
        alunosAtivos(e, inicioAnterior, inicio),
        engajamento(e),
        progressoPorModulo(e),
        destaquesPorXp(e, inicio),
        partidasPorJogo(e, inicio),
        convitesVencendo(e),
      ]);
    const [turmas, semTurma, atencao, instituicoes, semProfessor] = await Promise.all([
      instituicao ? turmasDaInstituicao(e, inicio) : null,
      instituicao ? alunosSemTurma(e) : null,
      instituicao ? alunosParaAcompanhar(e) : null,
      instituicao ? null : instituicoesMaisAtivas(e),
      instituicao ? turmasSemProfessor(e) : null,
    ]);

    return {
      dias,
      alunosComAcesso: alunos,
      ...montarAtividade(porDia, ativos, inicio, dias),
      engajamento: engaj,
      modulos,
      turmas,
      alunosSemTurma: semTurma,
      turmasSemProfessor: semProfessor,
      atencao,
      destaques,
      jogos,
      instituicoes,
      convitesVencendo: convites,
      atualizadoEm: e.now.toISOString(),
    };
  }
}
