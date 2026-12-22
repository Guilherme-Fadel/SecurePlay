import {
  janelaDeMeses,
  mesesDoRelatorio,
  montarRelatorio,
  rotuloDoMes,
  type LinhasDoRelatorio,
} from './relatorio-instituicao.regras';
import {
  nomeDaPlanilha,
  planilhaDoRelatorio,
} from './relatorio-instituicao.planilha';

const BOM = '﻿';
const vazias = (): LinhasDoRelatorio => ({
  eventos: [],
  ativos: [],
  quizzes: [],
  certificados: [],
  cadastrados: [],
  tarefas: [],
  desafios: [],
  turmas: [],
});

describe('Relatório da instituição: período', () => {
  it.each([
    [undefined, 6],
    ['', 6],
    ['3', 3],
    ['6', 6],
    ['12', 12],
    ['24', 6],
    ['abc', 6],
    ['-3', 6],
  ])('meses=%p vira %p', (valor, esperado) => {
    expect(mesesDoRelatorio(valor)).toBe(esperado);
  });

  it('usa o mês de Brasília: 02:00 UTC de 1º/12 ainda é novembro em SP', () => {
    const j = janelaDeMeses(new Date('2026-12-01T02:00:00Z'), 3);
    expect(j.meses).toEqual(['2026-09', '2026-10', '2026-11']);
    expect(j.hojeKey).toBe('2026-11-30');
    expect(j.inicioKey).toBe('2026-09-01');
    expect(j.inicio.toISOString()).toBe('2026-09-01T03:00:00.000Z');
  });

  it('a partir de 03:00 UTC de 1º/12 já é dezembro em SP', () => {
    const j = janelaDeMeses(new Date('2026-12-01T03:00:00Z'), 3);
    expect(j.meses).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(j.hojeKey).toBe('2026-12-01');
  });

  it('atravessa a virada do ano', () => {
    const j = janelaDeMeses(new Date('2026-02-15T15:00:00Z'), 6);
    expect(j.meses).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(janelaDeMeses(new Date('2026-12-06T12:00:00Z'), 12).meses).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
  });

  it('rótulo curto do mês', () => {
    expect(rotuloDoMes('2026-07')).toBe('jul/2026');
    expect(rotuloDoMes('2025-12')).toBe('dez/2025');
  });
});

describe('Relatório da instituição: agregação', () => {
  const now = new Date('2026-12-06T15:00:00Z');
  const janela = janelaDeMeses(now, 3);
  const contexto = {
    empresa: { id: 7, nome: 'Escola A' },
    meses: 3 as const,
    now,
  };
  const linhas: LinhasDoRelatorio = {
    turmas: [
      { id: 1, nome: '5º A', ano_letivo: 2026 },
      { id: 2, nome: '6º B', ano_letivo: 2026 },
    ],
    eventos: [
      { mes: '2026-11', turma_id: 1, tipo: 'aula', total: 4, xp: 40 },
      { mes: '2026-11', turma_id: 1, tipo: 'arcade', total: 3, xp: 30 },
      { mes: '2026-12', turma_id: 2, tipo: 'module', total: 1, xp: 50 },
      { mes: '2026-12', turma_id: null, tipo: 'aula', total: 2, xp: 20 },
      { mes: '2026-12', turma_id: 1, tipo: 'checkin', total: 5, xp: 10 },
      // Fora da janela (defensivo): não entra em nada.
      { mes: '2026-08', turma_id: 1, tipo: 'aula', total: 99, xp: 999 },
      // Turma inativa: entra na escola, não na tabela de turmas.
      { mes: '2026-12', turma_id: 9, tipo: 'arcade', total: 1, xp: 0 },
    ],
    ativos: [
      { mes: '2026-11', turma_id: 1, alunos: 2 },
      { mes: '2026-12', turma_id: 1, alunos: 1 },
      { mes: '2026-12', turma_id: 2, alunos: 1 },
      { mes: '2026-12', turma_id: null, alunos: 1 },
      { mes: 'periodo', turma_id: 1, alunos: 2 },
      { mes: 'periodo', turma_id: 2, alunos: 1 },
      { mes: 'periodo', turma_id: null, alunos: 1 },
    ],
    quizzes: [
      { mes: '2026-11', turma_id: 1, total: 2, soma: 150 },
      { mes: '2026-12', turma_id: 2, total: 1, soma: 60 },
    ],
    certificados: [{ mes: '2026-12', turma_id: 2, total: 1 }],
    cadastrados: [
      { mes: 'antes', turma_id: 1, total: 3 },
      { mes: '2026-11', turma_id: 2, total: 2 },
      { mes: '2026-12', turma_id: null, total: 1 },
    ],
    tarefas: [
      { mes: '2026-11', turma_id: 1, no_prazo: 2, atrasadas: 1, pendentes: 0 },
      { mes: '2026-12', turma_id: 2, no_prazo: 0, atrasadas: 0, pendentes: 2 },
    ],
    desafios: [
      { mes: '2026-10', turma_id: 1, batidos: 1, nao_batidos: 0 },
      { mes: '2026-12', turma_id: 2, batidos: 0, nao_batidos: 1 },
    ],
  };
  const r = montarRelatorio(linhas, janela, contexto);
  const mes = (m: string) => r.porMes.find((item) => item.mes === m)!;
  const turma = (id: number) => r.turmas.find((item) => item.id === id)!;

  it('cadastrados acumulam até o fim de cada mês', () => {
    expect(r.porMes.map((m) => m.alunosCadastrados)).toEqual([3, 5, 6]);
    expect(r.resumo.alunosCadastrados).toBe(6);
    expect(r.alunosSemTurma).toBe(1);
  });

  it('ativos por mês somam as turmas; no período vêm da contagem distinta', () => {
    expect(r.porMes.map((m) => m.alunosAtivos)).toEqual([0, 2, 3]);
    expect(r.resumo.alunosAtivos).toBe(4);
  });

  it('engajamento = ativos ÷ cadastrados, arredondado', () => {
    expect(mes('2026-11').engajamento).toBe(40);
    expect(mes('2026-12').engajamento).toBe(50);
    expect(mes('2026-10').engajamento).toBe(0);
    expect(r.resumo.engajamento).toBe(67);
    expect(turma(1).engajamento).toBe(67);
    expect(turma(2).engajamento).toBe(50);
  });

  it('soma aulas, módulos, partidas, certificados e XP médio por ativo', () => {
    expect(mes('2026-11')).toMatchObject({ aulas: 4, partidas: 3, xp: 70 });
    expect(mes('2026-11').xpMedio).toBe(35);
    expect(mes('2026-12')).toMatchObject({
      aulas: 2,
      modulos: 1,
      partidas: 1,
      certificados: 1,
      xp: 80,
    });
    expect(r.resumo).toMatchObject({
      aulas: 6,
      modulos: 1,
      partidas: 4,
      certificados: 1,
      xp: 150,
      xpMedio: 38,
    });
    expect(turma(1)).toMatchObject({ aulas: 4, partidas: 3, xp: 80 });
    expect(turma(1).xpMedio).toBe(40);
  });

  it('acerto médio nos quizzes é ponderado pelas tentativas; sem quiz fica null', () => {
    expect(mes('2026-11').acertoQuiz).toBe(75);
    expect(mes('2026-10').acertoQuiz).toBeNull();
    expect(r.resumo.acertoQuiz).toBe(70);
    expect(r.resumo.quizzes).toBe(3);
  });

  it('tarefas e desafios por mês, turma e período', () => {
    expect(r.resumo.tarefas).toEqual({
      noPrazo: 2,
      atrasadas: 1,
      pendentes: 2,
    });
    expect(turma(2).tarefas).toEqual({
      noPrazo: 0,
      atrasadas: 0,
      pendentes: 2,
    });
    expect(mes('2026-10').desafios).toEqual({ batidos: 1, naoBatidos: 0 });
    expect(r.resumo.desafios).toEqual({ batidos: 1, naoBatidos: 1 });
  });

  it('turma pequena mostra os números normalmente e o relatório não tem dado individual', () => {
    expect(turma(2).alunosCadastrados).toBe(2);
    const texto = JSON.stringify(r);
    expect(Object.keys(r)).toEqual([
      'empresa',
      'meses',
      'inicio',
      'fim',
      'resumo',
      'porMes',
      'turmas',
      'alunosSemTurma',
      'geradoEm',
    ]);
    expect(texto).not.toMatch(/usuario|apelido|nickname|"nome":"Aluno/i);
  });

  it('sem dados devolve todos os meses zerados', () => {
    const zerado = montarRelatorio(vazias(), janela, contexto);
    expect(zerado.porMes).toHaveLength(3);
    expect(zerado.resumo).toMatchObject({
      alunosCadastrados: 0,
      engajamento: 0,
      xpMedio: 0,
      acertoQuiz: null,
    });
    expect(zerado.turmas).toEqual([]);
  });
});

describe('Relatório da instituição: planilha', () => {
  const now = new Date('2026-12-06T15:00:00Z');
  const janela = janelaDeMeses(now, 3);
  const linhas = vazias();
  linhas.turmas = [
    { id: 1, nome: '=HYPERLINK("http://x";"clique")', ano_letivo: 2026 },
    { id: 2, nome: '+5º A', ano_letivo: 2026 },
    { id: 3, nome: '-turma', ano_letivo: 2026 },
    { id: 4, nome: '@turma', ano_letivo: 2026 },
    { id: 5, nome: '\tturma', ano_letivo: 2026 },
    { id: 6, nome: '\rturma', ano_letivo: 2026 },
  ];
  linhas.cadastrados = [{ mes: 'antes', turma_id: 1, total: 2 }];
  const r = montarRelatorio(linhas, janela, {
    empresa: { id: 7, nome: 'Escola; "Central"' },
    meses: 3,
    now,
  });
  const csv = planilhaDoRelatorio(r);
  const linhasCsv = csv.slice(1).split('\r\n');

  it('começa com BOM UTF-8, usa ; e quebra CRLF', () => {
    expect(csv.startsWith(BOM)).toBe(true);
    expect(linhasCsv[0]).toBe('Relatório da escola');
    expect(linhasCsv[1]).toBe('Escola;"Escola; ""Central"""');
    expect(linhasCsv[2]).toBe(
      'Período;01/10/2026 a 06/12/2026 (3 meses, horário de Brasília)',
    );
    expect(linhasCsv[3]).toBe(
      'Gerado em;06/12/2026, 12:00 (horário de Brasília)',
    );
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('traz a evolução por mês e a linha do período todo', () => {
    const cabecalho = linhasCsv.indexOf('Evolução por mês') + 1;
    expect(linhasCsv[cabecalho].split(';')).toEqual([
      'Mês',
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
    ]);
    expect(linhasCsv[cabecalho + 1]).toBe(
      'out/2026;2;0;0;0;0;0;0;0;;0;0;0;0;0',
    );
    expect(linhasCsv[cabecalho + 4]).toMatch(/^Período todo;2;/);
  });

  it('neutraliza fórmulas nos nomes das turmas', () => {
    const turmas = linhasCsv.slice(
      linhasCsv.indexOf('Comparação entre turmas ativas (período todo)') + 2,
    );
    expect(turmas[0]).toMatch(
      /^"'=HYPERLINK\(""http:\/\/x"";""clique""\)";2026;2;/,
    );
    expect(turmas[1]).toMatch(/^'\+5º A;/);
    expect(turmas[2]).toMatch(/^'-turma;/);
    expect(turmas[3]).toMatch(/^'@turma;/);
    expect(turmas[4]).toMatch(/^'\tturma;/);
    expect(csv).toContain('"\'\rturma"');
  });

  it('nome do arquivo sem dados pessoais nem nome da escola', () => {
    expect(nomeDaPlanilha(r)).toBe('relatorio-escola-3-meses-2026-12-06.csv');
  });
});
