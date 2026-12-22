import { BadRequestException } from '@nestjs/common';
import {
  contar,
  formatarPrazo,
  lerData,
  precisaLembrete,
  quandoVence,
  statusDoAluno,
  statusNaTurma,
  textoOpcional,
  validarDatasNovas,
  validarPrazo,
  visivelParaAluno,
} from './tarefas-regras';

const AGORA = new Date('2026-11-18T12:00:00.000Z'); // 9h em Brasília
const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
const em = (ms: number) => new Date(AGORA.getTime() + ms);

function erro(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    return (e as Error).message;
  }
  throw new Error('esperava erro');
}

describe('tarefas — status do aluno', () => {
  const prazo = em(DIA);

  it('professor: no prazo, com atraso e pendente', () => {
    expect(statusNaTurma(em(HORA), prazo)).toBe('no_prazo');
    expect(statusNaTurma(prazo, prazo)).toBe('no_prazo');
    expect(statusNaTurma(em(DIA + 1000), prazo)).toBe('atrasada');
    expect(statusNaTurma(null, prazo)).toBe('pendente');
    expect(statusNaTurma(undefined, prazo)).toBe('pendente');
  });

  it('aula concluída antes da tarefa existir conta no prazo', () => {
    expect(statusNaTurma(new Date('2025-01-01T00:00:00Z'), prazo)).toBe(
      'no_prazo',
    );
    expect(statusNaTurma(new Date(0), prazo)).toBe('no_prazo');
  });

  it('aluno: feita (mesmo com atraso), pendente ou atrasada sem fazer', () => {
    expect(statusDoAluno(em(HORA), prazo, AGORA)).toBe('feita');
    expect(statusDoAluno(em(2 * DIA), prazo, em(3 * DIA))).toBe('feita');
    expect(statusDoAluno(null, prazo, AGORA)).toBe('pendente');
    expect(statusDoAluno(null, prazo, prazo)).toBe('pendente');
    expect(statusDoAluno(null, prazo, em(DIA + 1000))).toBe('atrasada');
  });

  it('conta no prazo, atrasadas e pendentes só dos alunos informados', () => {
    const feitas = new Map([
      [1, em(HORA)],
      [2, em(2 * DIA)],
      [9, em(HORA)],
    ]);
    expect(contar([1, 2, 3, 4], feitas, prazo)).toEqual({
      no_prazo: 1,
      atrasadas: 1,
      pendentes: 2,
      total_alunos: 4,
    });
    expect(contar([], feitas, prazo)).toEqual({
      no_prazo: 0,
      atrasadas: 0,
      pendentes: 0,
      total_alunos: 0,
    });
  });

  it('o que o aluno vê: depois do início, atrasada por 30 dias, feita por 7', () => {
    const tarefa = { comeca_em: em(-DIA), prazo: em(DIA) };
    expect(visivelParaAluno(tarefa, null, AGORA)).toBe(true);
    expect(
      visivelParaAluno({ comeca_em: em(HORA), prazo: em(DIA) }, null, AGORA),
    ).toBe(false);
    expect(
      visivelParaAluno(
        { comeca_em: em(-40 * DIA), prazo: em(-29 * DIA) },
        null,
        AGORA,
      ),
    ).toBe(true);
    expect(
      visivelParaAluno(
        { comeca_em: em(-40 * DIA), prazo: em(-31 * DIA) },
        null,
        AGORA,
      ),
    ).toBe(false);
    expect(visivelParaAluno(tarefa, em(-6 * DIA), AGORA)).toBe(true);
    expect(visivelParaAluno(tarefa, em(-8 * DIA), AGORA)).toBe(false);
  });
});

describe('tarefas — datas', () => {
  it('início padrão é agora e prazo precisa ser depois', () => {
    const { comecaEm, prazo } = validarDatasNovas(null, em(DIA), AGORA);
    expect(comecaEm).toEqual(AGORA);
    expect(prazo).toEqual(em(DIA));
  });

  it('início alguns segundos no passado vira agora; muito antes é recusado', () => {
    expect(validarDatasNovas(em(-60 * 1000), em(DIA), AGORA).comecaEm).toEqual(
      AGORA,
    );
    expect(erro(() => validarDatasNovas(em(-HORA), em(DIA), AGORA))).toBe(
      'O início da tarefa não pode ficar no passado',
    );
  });

  it('prazo depois do início, no futuro e até 400 dias', () => {
    expect(erro(() => validarDatasNovas(em(DIA), em(DIA), AGORA))).toBe(
      'O prazo precisa ser depois do início',
    );
    expect(erro(() => validarDatasNovas(em(2 * DIA), em(DIA), AGORA))).toBe(
      'O prazo precisa ser depois do início',
    );
    expect(erro(() => validarDatasNovas(null, em(401 * DIA), AGORA))).toBe(
      'O prazo pode ser de no máximo 400 dias',
    );
    expect(validarDatasNovas(null, em(400 * DIA), AGORA).prazo).toEqual(
      em(400 * DIA),
    );
    expect(erro(() => validarPrazo(em(-2 * DIA), em(-DIA), AGORA))).toBe(
      'O prazo precisa estar no futuro',
    );
  });

  it('lê ISO com fuso, arredonda para segundos e recusa lixo', () => {
    expect(lerData('2026-11-18T08:00:00.900-03:00', 'Prazo')).toEqual(
      new Date('2026-11-18T11:00:00Z'),
    );
    expect(lerData(undefined, 'Prazo')).toBeNull();
    expect(erro(() => lerData('ontem', 'Prazo'))).toBe('Prazo inválida');
  });

  it('texto opcional aparado; vazio vira null', () => {
    expect(textoOpcional('  Leiam com calma  ')).toBe('Leiam com calma');
    expect(textoOpcional('   ')).toBeNull();
    expect(textoOpcional(undefined)).toBeNull();
    expect(textoOpcional(null)).toBeNull();
  });

  it('formata no horário de Brasília', () => {
    expect(formatarPrazo(new Date('2026-11-18T11:00:00Z'))).toBe('18/11 às 8h');
    expect(formatarPrazo(new Date('2026-11-18T11:30:00Z'))).toBe(
      '18/11 às 8h30',
    );
    expect(formatarPrazo(new Date('2026-12-01T02:05:00Z'))).toBe(
      '30/11 às 23h05',
    );
  });

  it('vence hoje ou amanhã pelo calendário de Brasília', () => {
    expect(quandoVence(new Date('2026-11-18T23:00:00Z'), AGORA)).toBe('hoje');
    // 01h UTC do dia 19 ainda é 22h do dia 18 em Brasília.
    expect(quandoVence(new Date('2026-11-19T01:00:00Z'), AGORA)).toBe('hoje');
    expect(quandoVence(new Date('2026-11-19T11:00:00Z'), AGORA)).toBe('amanhã');
  });
});

describe('tarefas — lembrete "vence amanhã"', () => {
  const base = {
    status: 'aberta',
    comeca_em: em(-3 * DIA),
    prazo: em(20 * HORA),
    created_at: em(-3 * DIA),
    lembrete_prazo: null as Date | null,
  };

  it('prazo nas próximas 24 h e ainda não lembrado', () => {
    expect(precisaLembrete(base, AGORA)).toBe(true);
  });

  it('não lembra fora da janela, cancelada, antes de começar ou já lembrada', () => {
    expect(precisaLembrete({ ...base, prazo: em(25 * HORA) }, AGORA)).toBe(
      false,
    );
    expect(precisaLembrete({ ...base, prazo: em(-HORA) }, AGORA)).toBe(false);
    expect(precisaLembrete({ ...base, status: 'cancelada' }, AGORA)).toBe(
      false,
    );
    expect(precisaLembrete({ ...base, comeca_em: em(HORA) }, AGORA)).toBe(
      false,
    );
    expect(
      precisaLembrete({ ...base, lembrete_prazo: base.prazo }, AGORA),
    ).toBe(false);
  });

  it('prazo alterado depois do lembrete libera outro', () => {
    expect(precisaLembrete({ ...base, lembrete_prazo: em(-DIA) }, AGORA)).toBe(
      true,
    );
  });

  it('tarefa criada já dentro das últimas 24 h só recebe o aviso de tarefa nova', () => {
    expect(
      precisaLembrete(
        { ...base, created_at: em(-HORA), comeca_em: em(-HORA) },
        AGORA,
      ),
    ).toBe(false);
  });
});
