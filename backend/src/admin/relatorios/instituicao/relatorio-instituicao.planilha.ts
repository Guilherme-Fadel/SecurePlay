import { APPLICATION_TIME_ZONE } from '../../../common/utils/date.utils';
import { toCsv } from '../../../common/utils/csv';
import {
  rotuloDoMes,
  type Indicadores,
  type RelatorioInstituicao,
} from './relatorio-instituicao.regras';

/** Planilha do relatório da instituição (só agregados por escola, mês e turma). */
const COLUNAS = [
  'Alunos cadastrados',
  'Alunos ativos',
  'Engajamento (%)',
  'Aulas concluídas',
  'Módulos concluídos',
  'Certificados emitidos',
  'Partidas de jogos',
  'XP médio por aluno ativo',
  'Acerto médio nos quizzes (%)',
  'Tarefas feitas no prazo',
  'Tarefas feitas com atraso',
  'Tarefas pendentes',
  'Desafios da semana batidos',
  'Desafios da semana não batidos',
];

const valores = (i: Indicadores) => [
  i.alunosCadastrados,
  i.alunosAtivos,
  i.engajamento,
  i.aulas,
  i.modulos,
  i.certificados,
  i.partidas,
  i.xpMedio,
  i.acertoQuiz ?? '',
  i.tarefas.noPrazo,
  i.tarefas.atrasadas,
  i.tarefas.pendentes,
  i.desafios.batidos,
  i.desafios.naoBatidos,
];

const dataBr = (dia: string) => dia.split('-').reverse().join('/');
const FORMATO_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: APPLICATION_TIME_ZONE,
  dateStyle: 'short',
  timeStyle: 'short',
});
const horaBr = (iso: string) => FORMATO_HORA.format(new Date(iso));

/**
 * Planilha para o Excel em português (`toCsv`: BOM, `;`, CRLF e células que
 * começam com = + - @ tab ou CR neutralizadas com apóstrofo). Três blocos:
 * cabeçalho, evolução por mês e comparação entre turmas.
 */
export function planilhaDoRelatorio(r: RelatorioInstituicao): string {
  const linhas: unknown[][] = [
    ['Escola', r.empresa.nome],
    [
      'Período',
      `${dataBr(r.inicio)} a ${dataBr(r.fim)} (${r.meses} meses, horário de Brasília)`,
    ],
    ['Gerado em', `${horaBr(r.geradoEm)} (horário de Brasília)`],
    [],
    ['Evolução por mês'],
    ['Mês', ...COLUNAS],
    ...r.porMes.map((m) => [rotuloDoMes(m.mes), ...valores(m)]),
    ['Período todo', ...valores(r.resumo)],
    [],
    ['Comparação entre turmas ativas (período todo)'],
    ['Turma', 'Ano letivo', ...COLUNAS],
    ...r.turmas.map((t) => [t.nome, t.anoLetivo, ...valores(t)]),
    ...(r.alunosSemTurma > 0
      ? [['Alunos sem turma', '', r.alunosSemTurma]]
      : []),
  ];
  return toCsv(['Relatório da escola'], linhas);
}

/** Nome do arquivo sem dado pessoal nem nome da escola. */
export function nomeDaPlanilha(r: RelatorioInstituicao): string {
  return `relatorio-escola-${r.meses}-meses-${r.fim}.csv`;
}
