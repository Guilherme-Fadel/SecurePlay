import { BadRequestException } from '@nestjs/common';
import {
  agrupamento,
  type AlunoExportado,
  type AtividadeComNota,
  faixasDoPeriodo,
  formatoEscolar,
  type FrequenciaDoAluno,
  identificador,
  nomeDoArquivo,
  notaDaTarefa,
  notaDoQuiz,
  partesDoNome,
  periodoDaExportacao,
  planilhaClassroom,
  planilhaFrequencia,
  planilhaMoodle,
  segundaDaSemana,
  separadorMoodle,
  titulosUnicos,
} from './exportacao-escolar.regras';

const BOM = '﻿';
// 07/12/2026 10h em Brasília (segunda-feira).
const AGORA = new Date('2026-12-07T13:00:00Z');

const ana: AlunoExportado = {
  id: 1,
  nome: 'Ana Maria Souza',
  apelido: 'Aninha',
  loginCode: 'SP-ABC123',
};
const bruno: AlunoExportado = {
  id: 2,
  nome: 'Bruno Lima',
  apelido: 'Bru',
  loginCode: null,
};
const malicioso: AlunoExportado = {
  id: 3,
  nome: '=HYPERLINK("http://x","clique")',
  apelido: null,
  loginCode: null,
};

const atividades: AtividadeComNota[] = [
  { titulo: 'Aula: Senhas fortes', notas: new Map([[1, 80]]) },
  {
    titulo: 'Tarefa: Quiz, rápido',
    notas: new Map([
      [1, 100],
      [2, 70],
    ]),
  },
  { titulo: '@Tarefa perigosa', notas: new Map([[3, 100]]) },
];

const linhas = (csv: string) => csv.replace(BOM, '').split('\r\n');

describe('exportação escolar — período', () => {
  it('mês atual (padrão): do dia 1 até hoje, em Brasília', () => {
    const p = periodoDaExportacao({}, AGORA);
    expect(p).toMatchObject({ deKey: '2026-12-01', ateKey: '2026-12-07' });
    expect(p.inicio.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(p.fim.toISOString()).toBe('2026-12-08T02:59:59.999Z');
  });

  it('dia de Brasília, não do UTC: 23h30 de 30/11 ainda é novembro', () => {
    const p = periodoDaExportacao(
      { periodo: 'mes_atual' },
      new Date('2026-12-01T02:30:00Z'),
    );
    expect(p.deKey).toBe('2026-11-01');
    expect(p.ateKey).toBe('2026-11-30');
  });

  it('últimos 30 e 90 dias contam hoje', () => {
    expect(periodoDaExportacao({ periodo: '30d' }, AGORA).deKey).toBe(
      '2026-11-08',
    );
    expect(periodoDaExportacao({ periodo: '90d' }, AGORA).deKey).toBe(
      '2026-09-09',
    );
  });

  it('personalizado de até 12 meses, sem futuro e em ordem', () => {
    expect(
      periodoDaExportacao(
        { periodo: 'personalizado', de: '2025-12-07', ate: '2026-12-07' },
        AGORA,
      ),
    ).toMatchObject({ deKey: '2025-12-07', ateKey: '2026-12-07' });
    const recusa = (de?: string, ate?: string, periodo = 'personalizado') =>
      expect(() => periodoDaExportacao({ periodo, de, ate }, AGORA)).toThrow(
        BadRequestException,
      );
    recusa('2025-12-06', '2026-12-07');
    recusa('2026-12-01', '2026-12-08');
    recusa('2026-12-05', '2026-12-01');
    recusa('2026-02-30', '2026-03-01');
    recusa('01/12/2026', '2026-12-05');
    recusa(undefined, '2026-12-05');
    recusa(undefined, undefined, 'semestre');
  });
});

describe('exportação escolar — parâmetros', () => {
  it('formato, separador e agrupamento só aceitam os valores conhecidos', () => {
    expect(formatoEscolar('moodle')).toBe('moodle');
    expect(() => formatoEscolar('xlsx')).toThrow(BadRequestException);
    expect(separadorMoodle()).toBe(',');
    expect(separadorMoodle('ponto-e-virgula')).toBe(';');
    expect(() => separadorMoodle('tab')).toThrow(BadRequestException);
    expect(agrupamento()).toBe('semana');
    expect(agrupamento('mes')).toBe('mes');
    expect(() => agrupamento('dia')).toThrow(BadRequestException);
  });
});

describe('exportação escolar — notas', () => {
  it('tarefa: 100 no prazo, 70 com atraso, vazio pendente', () => {
    expect(notaDaTarefa('no_prazo')).toBe(100);
    expect(notaDaTarefa('atrasada')).toBe(70);
    expect(notaDaTarefa('pendente')).toBeNull();
  });

  it('quiz: 0 a 100 arredondado; fora disso, sem nota', () => {
    expect(notaDoQuiz('83.4')).toBe(83);
    expect(notaDoQuiz(0)).toBe(0);
    expect(notaDoQuiz(null)).toBeNull();
    expect(notaDoQuiz('abc')).toBeNull();
    expect(notaDoQuiz(140)).toBeNull();
  });

  it('identificador: código de acesso; sem ele, "Nome (apelido)"', () => {
    expect(identificador(ana)).toBe('SP-ABC123');
    expect(identificador(bruno)).toBe('Bruno Lima (Bru)');
    expect(identificador({ ...bruno, apelido: null })).toBe('Bruno Lima');
  });

  it('títulos repetidos ganham número; vazio vira "Atividade"', () => {
    expect(titulosUnicos(['A', 'B', 'A', ' ', 'A'])).toEqual([
      'A',
      'B',
      'A (2)',
      'Atividade',
      'A (3)',
    ]);
    expect(partesDoNome('  Ana  Maria Souza ')).toEqual({
      primeiro: 'Ana',
      resto: 'Maria Souza',
    });
  });
});

describe('exportação escolar — Google Classroom', () => {
  const csv = planilhaClassroom([ana, bruno, malicioso], atividades);

  it('UTF-8 sem BOM, vírgula, CRLF e cabeçalho do Classroom', () => {
    expect(csv.startsWith(BOM)).toBe(false);
    expect(linhas(csv)[0]).toBe(
      'Last Name,First Name,Email Address,Aula: Senhas fortes,"Tarefa: Quiz, rápido",\'@Tarefa perigosa',
    );
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('uma linha por aluno, notas e vazios na ordem das colunas', () => {
    const [, l1, l2] = linhas(csv);
    expect(l1).toBe('Maria Souza,Ana,SP-ABC123,80,100,');
    expect(l2).toBe('Lima,Bruno,Bruno Lima (Bru),,70,');
  });

  it('anti-fórmula em todas as células, inclusive nomes', () => {
    expect(linhas(csv)[3]).toBe(
      `,"'=HYPERLINK(""http://x"",""clique"")","'=HYPERLINK(""http://x"",""clique"")",,,100`,
    );
  });
});

describe('exportação escolar — Moodle', () => {
  it('cabeçalho simples, vírgula por padrão, sem BOM', () => {
    const csv = planilhaMoodle([ana, bruno], atividades, ',');
    expect(csv.startsWith(BOM)).toBe(false);
    expect(linhas(csv)).toEqual([
      'Identificador,Nome completo,Aula: Senhas fortes,"Tarefa: Quiz, rápido",\'@Tarefa perigosa',
      'SP-ABC123,Ana Maria Souza,80,100,',
      'Bruno Lima (Bru),Bruno Lima,,70,',
      '',
    ]);
  });

  it('opção de ponto e vírgula', () => {
    const csv = planilhaMoodle([malicioso], atividades, ';');
    expect(linhas(csv)[0]).toBe(
      "Identificador;Nome completo;Aula: Senhas fortes;Tarefa: Quiz, rápido;'@Tarefa perigosa",
    );
    expect(linhas(csv)[1]).toBe(
      `"'=HYPERLINK(""http://x"",""clique"")";"'=HYPERLINK(""http://x"",""clique"")";;;100`,
    );
  });
});

describe('exportação escolar — frequência', () => {
  const periodo = periodoDaExportacao(
    { periodo: 'personalizado', de: '2026-11-25', ate: '2026-12-07' },
    AGORA,
  );
  const frequencia = new Map<number, FrequenciaDoAluno>([
    [
      1,
      {
        dias: new Set(['2026-11-25', '2026-11-30', '2026-12-01', '2026-12-07']),
        aulas: 3,
        partidas: 5,
        xp: 240,
      },
    ],
  ]);

  it('semanas começam na segunda; meses em ordem', () => {
    expect(segundaDaSemana('2026-12-06')).toBe('2026-11-30');
    expect(segundaDaSemana('2026-12-07')).toBe('2026-12-07');
    expect(faixasDoPeriodo(periodo, 'semana').map((f) => f.chave)).toEqual([
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
    ]);
    expect(faixasDoPeriodo(periodo, 'mes').map((f) => f.rotulo)).toEqual([
      'Dias ativos nov/2026',
      'Dias ativos dez/2026',
    ]);
  });

  it('BOM, ponto e vírgula, dias por semana e totais; sem atividade = zeros', () => {
    const csv = planilhaFrequencia([ana, bruno], frequencia, periodo, 'semana');
    expect(csv.startsWith(BOM)).toBe(true);
    expect(linhas(csv)).toEqual([
      'Aluno;Identificador;Dias com atividade;Dias ativos sem. 23/11/2026;Dias ativos sem. 30/11/2026;Dias ativos sem. 07/12/2026;Aulas concluídas;Partidas;XP no período',
      'Ana Maria Souza;SP-ABC123;4;1;2;1;3;5;240',
      'Bruno Lima;Bruno Lima (Bru);0;0;0;0;0;0;0',
      '',
    ]);
  });

  it('por mês e com anti-fórmula no nome', () => {
    const csv = planilhaFrequencia([malicioso], new Map(), periodo, 'mes');
    expect(linhas(csv)[1].startsWith(`"'=HYPERLINK`)).toBe(true);
    expect(linhas(csv)[0]).toContain(
      'Dias ativos nov/2026;Dias ativos dez/2026',
    );
  });
});

describe('exportação escolar — arquivo', () => {
  it('nome sem dados pessoais: id da turma, formato e período', () => {
    const p = periodoDaExportacao({}, AGORA);
    expect(nomeDoArquivo(7, 'classroom', p)).toBe(
      'turma-7-notas-classroom-2026-12-01-a-2026-12-07.csv',
    );
    expect(nomeDoArquivo(7, 'moodle', p)).toBe(
      'turma-7-notas-moodle-2026-12-01-a-2026-12-07.csv',
    );
    expect(nomeDoArquivo(7, 'frequencia', p)).toBe(
      'turma-7-frequencia-2026-12-01-a-2026-12-07.csv',
    );
  });
});
