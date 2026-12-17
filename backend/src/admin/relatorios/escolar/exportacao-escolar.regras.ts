import { BadRequestException } from '@nestjs/common';
import { getLocalDateKey } from '../../../common/utils/date.utils';
import { csvCom, type SeparadorCsv } from '../../../common/utils/csv';
import type { StatusNaTurma } from '../../../turma/tarefas/tarefas-regras';
import { rotuloDoMes } from '../instituicao/relatorio-instituicao.regras';

/**
 * R9, primeira fase: planilhas que a escola importa no próprio sistema (Google
 * Classroom, Moodle) e a frequência de atividade. Sem I/O: período, notas e
 * montagem do CSV. O período segue o calendário de Brasília (-03:00 fixo).
 */
export const FORMATOS_ESCOLARES = [
  'classroom',
  'moodle',
  'frequencia',
] as const;
export type FormatoEscolar = (typeof FORMATOS_ESCOLARES)[number];

export const PERIODOS = ['mes_atual', '30d', '90d', 'personalizado'] as const;
export type TipoPeriodo = (typeof PERIODOS)[number];

/** "Até 12 meses": 366 dias contando o primeiro e o último. */
export const MAXIMO_DIAS_PERIODO = 366;
/** Tarefa feita depois do prazo vale esta nota; no prazo, 100. */
export const NOTA_TAREFA_NO_PRAZO = 100;
export const NOTA_TAREFA_ATRASADA = 70;

const DIA_MS = 24 * 60 * 60 * 1000;
const CHAVE = /^\d{4}-\d{2}-\d{2}$/;

export function formatoEscolar(valor: string): FormatoEscolar {
  if (!(FORMATOS_ESCOLARES as readonly string[]).includes(valor))
    throw new BadRequestException('Formato de exportação inválido');
  return valor as FormatoEscolar;
}

export interface Periodo {
  /** Primeiro e último dia (`YYYY-MM-DD`, Brasília), inclusive. */
  deKey: string;
  ateKey: string;
  /** Meia-noite do primeiro dia e o último milissegundo do último dia. */
  inicio: Date;
  fim: Date;
}

const diaUtc = (chave: string) => Date.parse(`${chave}T00:00:00Z`);
const chaveUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const somarDias = (chave: string, dias: number) =>
  chaveUtc(diaUtc(chave) + dias * DIA_MS);

function chaveValida(valor: string | undefined, rotulo: string): string {
  if (
    !valor ||
    !CHAVE.test(valor) ||
    Number.isNaN(diaUtc(valor)) ||
    chaveUtc(diaUtc(valor)) !== valor
  )
    throw new BadRequestException(`${rotulo} inválida`);
  return valor;
}

/**
 * `mes_atual` (padrão): do dia 1 até hoje; `30d`/`90d`: os últimos 30/90 dias
 * com hoje; `personalizado`: `de` e `ate` (`YYYY-MM-DD`), até hoje e no
 * máximo 12 meses.
 */
export function periodoDaExportacao(
  consulta: { periodo?: string; de?: string; ate?: string },
  agora: Date,
): Periodo {
  const hoje = getLocalDateKey(agora);
  const tipo = consulta.periodo ?? 'mes_atual';
  let deKey: string;
  let ateKey = hoje;
  if (tipo === 'mes_atual') deKey = `${hoje.slice(0, 7)}-01`;
  else if (tipo === '30d') deKey = somarDias(hoje, -29);
  else if (tipo === '90d') deKey = somarDias(hoje, -89);
  else if (tipo === 'personalizado') {
    deKey = chaveValida(consulta.de, 'Data inicial');
    ateKey = chaveValida(consulta.ate, 'Data final');
    if (ateKey > hoje)
      throw new BadRequestException('A data final não pode ficar no futuro');
    if (deKey > ateKey)
      throw new BadRequestException(
        'A data inicial precisa ser antes da final',
      );
    if ((diaUtc(ateKey) - diaUtc(deKey)) / DIA_MS + 1 > MAXIMO_DIAS_PERIODO)
      throw new BadRequestException('O período pode ter no máximo 12 meses');
  } else throw new BadRequestException('Período inválido');
  // Brasília não tem horário de verão desde 2019: o deslocamento é fixo.
  return {
    deKey,
    ateKey,
    inicio: new Date(`${deKey}T00:00:00.000-03:00`),
    fim: new Date(`${ateKey}T23:59:59.999-03:00`),
  };
}

export function separadorMoodle(valor?: string): SeparadorCsv {
  if (valor === undefined || valor === 'virgula') return ',';
  if (valor === 'ponto-e-virgula') return ';';
  throw new BadRequestException('Separador inválido');
}

export type Agrupamento = 'semana' | 'mes';
export function agrupamento(valor?: string): Agrupamento {
  if (valor === undefined || valor === 'semana') return 'semana';
  if (valor === 'mes') return 'mes';
  throw new BadRequestException('Agrupamento inválido');
}

export interface AlunoExportado {
  id: number;
  nome: string;
  apelido: string | null;
  loginCode: string | null;
}

/**
 * Coluna de identificação: alunos do SecurePlay em geral não têm e-mail; vai o
 * código de acesso (SP-…) e, sem ele, "Nome (apelido)". A escola troca pelo
 * e-mail ou pela matrícula do sistema dela antes de importar.
 */
export function identificador(aluno: AlunoExportado): string {
  if (aluno.loginCode) return aluno.loginCode;
  return aluno.apelido ? `${aluno.nome} (${aluno.apelido})` : aluno.nome;
}

export function notaDaTarefa(status: StatusNaTurma): number | null {
  if (status === 'no_prazo') return NOTA_TAREFA_NO_PRAZO;
  if (status === 'atrasada') return NOTA_TAREFA_ATRASADA;
  return null;
}

/** Acerto do quiz (0 a 100), inteiro; fora disso ou ilegível = sem nota. */
export function notaDoQuiz(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const nota = Number(valor);
  if (!Number.isFinite(nota) || nota < 0 || nota > 100) return null;
  return Math.round(nota);
}

export interface AtividadeComNota {
  titulo: string;
  /** Nota por aluno; sem entrada = célula vazia. */
  notas: Map<number, number>;
}

/** Títulos únicos: o sistema da escola casa a coluna pelo nome da atividade. */
export function titulosUnicos(titulos: string[]): string[] {
  const vistos = new Map<string, number>();
  return titulos.map((original) => {
    const base = original.trim() || 'Atividade';
    const vezes = (vistos.get(base) ?? 0) + 1;
    vistos.set(base, vezes);
    return vezes === 1 ? base : `${base} (${vezes})`;
  });
}

function notasDoAluno(atividades: AtividadeComNota[], alunoId: number) {
  return atividades.map((a) => a.notas.get(alunoId) ?? '');
}

/** Primeiro nome e o resto, para as colunas de nome do Classroom. */
export function partesDoNome(nome: string): {
  primeiro: string;
  resto: string;
} {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  return { primeiro: partes[0] ?? '', resto: partes.slice(1).join(' ') };
}

export const CABECALHO_CLASSROOM = [
  'Last Name',
  'First Name',
  'Email Address',
] as const;
export const CABECALHO_MOODLE = ['Identificador', 'Nome completo'] as const;

/**
 * Google Classroom: o mesmo layout da planilha de notas que o Classroom exporta
 * (sobrenome, nome, e-mail e uma coluna por atividade), em CSV UTF-8 com vírgula
 * e sem BOM, como o Planilhas Google espera.
 */
export function planilhaClassroom(
  alunos: AlunoExportado[],
  atividades: AtividadeComNota[],
): string {
  const titulos = titulosUnicos(atividades.map((a) => a.titulo));
  return csvCom(
    [...CABECALHO_CLASSROOM, ...titulos],
    alunos.map((aluno) => {
      const { primeiro, resto } = partesDoNome(aluno.nome);
      return [
        resto,
        primeiro,
        identificador(aluno),
        ...notasDoAluno(atividades, aluno.id),
      ];
    }),
    { separador: ',', bom: false },
  );
}

/**
 * Moodle (importação de notas por CSV): cabeçalho simples com o identificador,
 * o nome e uma coluna por item de nota. UTF-8 sem BOM; vírgula por padrão
 * (o padrão do Moodle) ou ponto e vírgula.
 */
export function planilhaMoodle(
  alunos: AlunoExportado[],
  atividades: AtividadeComNota[],
  separador: SeparadorCsv,
): string {
  const titulos = titulosUnicos(atividades.map((a) => a.titulo));
  return csvCom(
    [...CABECALHO_MOODLE, ...titulos],
    alunos.map((aluno) => [
      identificador(aluno),
      aluno.nome,
      ...notasDoAluno(atividades, aluno.id),
    ]),
    { separador, bom: false },
  );
}

export interface Faixa {
  chave: string;
  rotulo: string;
}

const dataBr = (chave: string) => chave.split('-').reverse().join('/');

/** Segunda-feira da semana de um dia (`YYYY-MM-DD`). */
export function segundaDaSemana(chave: string): string {
  const dia = new Date(diaUtc(chave)).getUTCDay();
  return somarDias(chave, -(dia === 0 ? 6 : dia - 1));
}

export function chaveDaFaixa(dia: string, modo: Agrupamento): string {
  return modo === 'mes' ? dia.slice(0, 7) : segundaDaSemana(dia);
}

/** Semanas (de segunda) ou meses que o período toca, em ordem. */
export function faixasDoPeriodo(periodo: Periodo, modo: Agrupamento): Faixa[] {
  const faixas: Faixa[] = [];
  let atual = chaveDaFaixa(periodo.deKey, modo);
  const ultima = chaveDaFaixa(periodo.ateKey, modo);
  while (atual <= ultima) {
    faixas.push({
      chave: atual,
      rotulo:
        modo === 'mes'
          ? `Dias ativos ${rotuloDoMes(atual)}`
          : `Dias ativos sem. ${dataBr(atual)}`,
    });
    if (modo === 'mes') {
      const [ano, mes] = atual.split('-').map(Number);
      atual =
        mes === 12
          ? `${ano + 1}-01`
          : `${ano}-${String(mes + 1).padStart(2, '0')}`;
    } else atual = somarDias(atual, 7);
  }
  return faixas;
}

export interface FrequenciaDoAluno {
  /** Dias (`YYYY-MM-DD`, Brasília) com alguma atividade no período. */
  dias: Set<string>;
  aulas: number;
  partidas: number;
  xp: number;
}

export const CABECALHO_FREQUENCIA_INICIO = [
  'Aluno',
  'Identificador',
  'Dias com atividade',
] as const;
export const CABECALHO_FREQUENCIA_FIM = [
  'Aulas concluídas',
  'Partidas',
  'XP no período',
] as const;

/** Linhas da frequência (as mesmas no CSV e no PDF). */
export function tabelaFrequencia(
  alunos: AlunoExportado[],
  frequencia: Map<number, FrequenciaDoAluno>,
  periodo: Periodo,
  modo: Agrupamento,
): { cabecalho: string[]; linhas: unknown[][] } {
  const faixas = faixasDoPeriodo(periodo, modo);
  return {
    cabecalho: [
      ...CABECALHO_FREQUENCIA_INICIO,
      ...faixas.map((f) => f.rotulo),
      ...CABECALHO_FREQUENCIA_FIM,
    ],
    linhas: alunos.map((aluno) => {
      const dados = frequencia.get(aluno.id);
      const dias = [...(dados?.dias ?? [])];
      const porFaixa = new Map<string, number>();
      for (const dia of dias) {
        const chave = chaveDaFaixa(dia, modo);
        porFaixa.set(chave, (porFaixa.get(chave) ?? 0) + 1);
      }
      return [
        aluno.nome,
        identificador(aluno),
        dias.length,
        ...faixas.map((f) => porFaixa.get(f.chave) ?? 0),
        dados?.aulas ?? 0,
        dados?.partidas ?? 0,
        dados?.xp ?? 0,
      ];
    }),
  };
}

/** Frequência de atividade para o Excel em português: BOM, `;` e CRLF. */
export function planilhaFrequencia(
  ...args: Parameters<typeof tabelaFrequencia>
): string {
  const { cabecalho, linhas } = tabelaFrequencia(...args);
  return csvCom(cabecalho, linhas);
}

/** Nome do arquivo sem dados pessoais: só o id da turma, o formato e o período. */
export function nomeDoArquivo(
  turmaId: number,
  formato: FormatoEscolar,
  periodo: Periodo,
  extensao: 'csv' | 'pdf' = 'csv',
): string {
  const tipo = {
    classroom: 'notas-classroom',
    moodle: 'notas-moodle',
    frequencia: 'frequencia',
  }[formato];
  return `turma-${turmaId}-${tipo}-${periodo.deKey}-a-${periodo.ateKey}.${extensao}`;
}
