import { getLocalDateKey } from '../../../common/utils/date.utils';
import { num, type Linha } from '../../painel/painel-consultas';

/**
 * Relatório da instituição (R5), sem I/O: período em meses de calendário de
 * Brasília, soma das linhas agregadas no banco e a planilha. Só agregados por
 * escola, mês e turma; nenhum dado individual de aluno.
 */
export type MesesDoRelatorio = 3 | 6 | 12;

export function mesesDoRelatorio(valor?: string): MesesDoRelatorio {
  const meses = Number(valor);
  return meses === 3 || meses === 12 ? meses : 6;
}

const NOMES_MES = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

/** `2026-07` → `jul/2026`. */
export function rotuloDoMes(mes: string): string {
  const [ano, numero] = mes.split('-');
  return `${NOMES_MES[Number(numero) - 1] ?? numero}/${ano}`;
}

export interface Janela {
  /** Meses do período, do mais antigo ao atual (`YYYY-MM`). */
  meses: string[];
  /** Meia-noite (Brasília) do primeiro dia do mês mais antigo. */
  inicio: Date;
  /** Primeiro dia do período e hoje (`YYYY-MM-DD`), no calendário de Brasília. */
  inicioKey: string;
  hojeKey: string;
}

/** Últimos `quantos` meses de calendário (o atual, ainda em andamento, incluído). */
export function janelaDeMeses(now: Date, quantos: number): Janela {
  const hojeKey = getLocalDateKey(now);
  const [ano, mes] = hojeKey.split('-').map(Number);
  const meses = Array.from({ length: quantos }, (_, index) => {
    const total = ano * 12 + (mes - 1) - (quantos - 1 - index);
    const m = (total % 12) + 1;
    return `${Math.floor(total / 12)}-${String(m).padStart(2, '0')}`;
  });
  const inicioKey = `${meses[0]}-01`;
  // Brasília não tem horário de verão desde 2019: o deslocamento é fixo.
  return {
    meses,
    inicio: new Date(`${inicioKey}T00:00:00-03:00`),
    inicioKey,
    hojeKey,
  };
}

export interface Indicadores {
  alunosCadastrados: number;
  alunosAtivos: number;
  /** Ativos ÷ cadastrados × 100, arredondado. */
  engajamento: number;
  aulas: number;
  modulos: number;
  certificados: number;
  partidas: number;
  xp: number;
  /** XP somado ÷ alunos ativos, arredondado. */
  xpMedio: number;
  /** Acerto médio nos quizzes de aula (0 a 100); `null` sem quiz no período. */
  acertoQuiz: number | null;
  quizzes: number;
  tarefas: { noPrazo: number; atrasadas: number; pendentes: number };
  desafios: { batidos: number; naoBatidos: number };
}

interface Acumulado {
  cadastrados: number;
  ativos: number;
  aulas: number;
  modulos: number;
  certificados: number;
  partidas: number;
  xp: number;
  quizSoma: number;
  quizzes: number;
  noPrazo: number;
  atrasadas: number;
  pendentes: number;
  batidos: number;
  naoBatidos: number;
}

const vazio = (): Acumulado => ({
  cadastrados: 0,
  ativos: 0,
  aulas: 0,
  modulos: 0,
  certificados: 0,
  partidas: 0,
  xp: 0,
  quizSoma: 0,
  quizzes: 0,
  noPrazo: 0,
  atrasadas: 0,
  pendentes: 0,
  batidos: 0,
  naoBatidos: 0,
});

export function percentual(parte: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round((parte / total) * 100)) : 0;
}

function finalizar(a: Acumulado): Indicadores {
  return {
    alunosCadastrados: a.cadastrados,
    alunosAtivos: a.ativos,
    engajamento: percentual(a.ativos, a.cadastrados),
    aulas: a.aulas,
    modulos: a.modulos,
    certificados: a.certificados,
    partidas: a.partidas,
    xp: a.xp,
    xpMedio: a.ativos > 0 ? Math.round(a.xp / a.ativos) : 0,
    acertoQuiz: a.quizzes > 0 ? Math.round(a.quizSoma / a.quizzes) : null,
    quizzes: a.quizzes,
    tarefas: {
      noPrazo: a.noPrazo,
      atrasadas: a.atrasadas,
      pendentes: a.pendentes,
    },
    desafios: { batidos: a.batidos, naoBatidos: a.naoBatidos },
  };
}

/** Linhas agregadas no banco, todas por (mês, turma); `turma_id` nulo = aluno sem turma. */
export interface LinhasDoRelatorio {
  eventos: Linha[];
  ativos: Linha[];
  quizzes: Linha[];
  certificados: Linha[];
  cadastrados: Linha[];
  tarefas: Linha[];
  desafios: Linha[];
  turmas: Linha[];
}

const TIPOS: Record<string, 'aulas' | 'modulos' | 'partidas'> = {
  aula: 'aulas',
  module: 'modulos',
  arcade: 'partidas',
};

export interface TurmaDoRelatorio extends Indicadores {
  id: number;
  nome: string;
  anoLetivo: number;
}

export interface RelatorioInstituicao {
  empresa: { id: number; nome: string };
  /** 1 = um mês fechado (relatório mensal por e-mail). */
  meses: MesesDoRelatorio | 1;
  inicio: string;
  fim: string;
  resumo: Indicadores;
  porMes: Array<Indicadores & { mes: string }>;
  turmas: TurmaDoRelatorio[];
  alunosSemTurma: number;
  geradoEm: string;
}

const turmaDaLinha = (row: Linha): number | null =>
  row.turma_id === null || row.turma_id === undefined
    ? null
    : num(row.turma_id);

/**
 * Soma as linhas por mês, por turma e no período. Um aluno está em no máximo
 * uma turma (`turma_aluno` tem o aluno como chave), então somar os ativos das
 * turmas de um mês dá os ativos distintos do mês; no período, a consulta já
 * traz a contagem distinta (`mes = 'periodo'`).
 */
class Somador {
  readonly porMes: Map<string, Acumulado>;
  readonly porTurma: Map<number, Acumulado>;
  readonly periodo = vazio();
  semTurma = 0;

  constructor(meses: string[], turmas: Linha[]) {
    this.porMes = new Map(meses.map((mes) => [mes, vazio()]));
    this.porTurma = new Map(turmas.map((t) => [num(t.id), vazio()]));
  }

  private turma(row: Linha): Acumulado | undefined {
    const id = turmaDaLinha(row);
    return id === null ? undefined : this.porTurma.get(id);
  }

  /** Linha de um mês do período: vale para o mês, a turma (se ativa) e o total. */
  somar(rows: Linha[], aplicar: (a: Acumulado, row: Linha) => void) {
    for (const row of rows) {
      const mes = this.porMes.get(String(row.mes));
      if (!mes) continue;
      for (const a of [mes, this.turma(row), this.periodo])
        if (a) aplicar(a, row);
    }
  }

  ativos(rows: Linha[]) {
    for (const row of rows) {
      const alunos = num(row.alunos);
      if (row.mes !== 'periodo') {
        const mes = this.porMes.get(String(row.mes));
        if (mes) mes.ativos += alunos;
        continue;
      }
      this.periodo.ativos += alunos;
      const turma = this.turma(row);
      if (turma) turma.ativos += alunos;
    }
  }

  /** Cadastrados: acumulado até o fim de cada mês (contas de aluno ativas hoje). */
  cadastrados(rows: Linha[]) {
    for (const row of rows) {
      const total = num(row.total);
      const chave = String(row.mes);
      this.periodo.cadastrados += total;
      const turma = this.turma(row);
      if (turma) turma.cadastrados += total;
      if (turmaDaLinha(row) === null) this.semTurma += total;
      for (const [mes, a] of this.porMes)
        if (chave === 'antes' || chave <= mes) a.cadastrados += total;
    }
  }
}

export function montarRelatorio(
  linhas: LinhasDoRelatorio,
  janela: Janela,
  contexto: {
    empresa: { id: number; nome: string };
    meses: MesesDoRelatorio | 1;
    now: Date;
  },
): RelatorioInstituicao {
  const s = new Somador(janela.meses, linhas.turmas);
  s.somar(linhas.eventos, (a, row) => {
    a.xp += num(row.xp);
    const chave = TIPOS[String(row.tipo)];
    if (chave) a[chave] += num(row.total);
  });
  s.somar(linhas.quizzes, (a, row) => {
    a.quizSoma += num(row.soma);
    a.quizzes += num(row.total);
  });
  s.somar(linhas.certificados, (a, row) => {
    a.certificados += num(row.total);
  });
  s.somar(linhas.tarefas, (a, row) => {
    a.noPrazo += num(row.no_prazo);
    a.atrasadas += num(row.atrasadas);
    a.pendentes += num(row.pendentes);
  });
  s.somar(linhas.desafios, (a, row) => {
    a.batidos += num(row.batidos);
    a.naoBatidos += num(row.nao_batidos);
  });
  s.ativos(linhas.ativos);
  s.cadastrados(linhas.cadastrados);

  return {
    empresa: contexto.empresa,
    meses: contexto.meses,
    inicio: janela.inicioKey,
    fim: janela.hojeKey,
    resumo: finalizar(s.periodo),
    porMes: janela.meses.map((mes) => ({
      mes,
      ...finalizar(s.porMes.get(mes)!),
    })),
    turmas: linhas.turmas.map((t) => ({
      id: num(t.id),
      nome: typeof t.nome === 'string' ? t.nome : '',
      anoLetivo: num(t.ano_letivo),
      ...finalizar(s.porTurma.get(num(t.id))!),
    })),
    alunosSemTurma: s.semTurma,
    geradoEm: contexto.now.toISOString(),
  };
}
