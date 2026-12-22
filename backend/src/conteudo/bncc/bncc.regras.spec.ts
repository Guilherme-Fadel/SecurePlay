import { BadRequestException } from '@nestjs/common';
import {
  agregarBncc,
  idsDeHabilidades,
  limparHabilidade,
  termoDeBusca,
  type MarcaBncc,
} from './bncc.regras';

const erros = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    return (
      (e as BadRequestException).getResponse() as {
        erros: { caminho: string }[];
      }
    ).erros.map((x) => x.caminho);
  }
  throw new Error('não lançou');
};

describe('R8: catálogo da BNCC', () => {
  it('normaliza o código (maiúsculas, sem espaços) e limpa os textos', () => {
    expect(
      limparHabilidade(
        {
          codigo: ' ef15lp01 ',
          descricao: '  Identificar a função social de textos  ',
          eixo: 'Língua Portuguesa',
          ano_inicial: 1,
          ano_final: 5,
        },
        true,
      ),
    ).toEqual({
      codigo: 'EF15LP01',
      descricao: 'Identificar a função social de textos',
      eixo: 'Língua Portuguesa',
      ano_inicial: 1,
      ano_final: 5,
    });
  });

  it('criação exige código e descrição; recusa HTML, símbolos e anos invertidos', () => {
    expect(erros(() => limparHabilidade({}, true))).toEqual([
      'codigo',
      'descricao',
    ]);
    expect(
      erros(() =>
        limparHabilidade(
          { codigo: 'EF<b>', descricao: '<img src=x onerror=alert(1)>' },
          true,
        ),
      ),
    ).toEqual(['codigo', 'descricao']);
    expect(
      erros(() =>
        limparHabilidade(
          { codigo: 'EF05', descricao: 'x', ano_inicial: 5, ano_final: 3 },
          true,
        ),
      ),
    ).toEqual(['ano_final']);
    expect(
      erros(() => limparHabilidade({ codigo: '=CMD', descricao: 'x' }, true)),
    ).toEqual(['codigo']);
  });

  it('edição parcial confere o intervalo com os anos já gravados', () => {
    expect(
      erros(() =>
        limparHabilidade({ ano_final: 2 }, false, {
          ano_inicial: 4,
          ano_final: 5,
        }),
      ),
    ).toEqual(['ano_final']);
    expect(limparHabilidade({ ativo: false }, false)).toEqual({ ativo: false });
    expect(limparHabilidade({ ano_inicial: null }, false)).toEqual({
      ano_inicial: null,
    });
  });

  it('marcação: até 10 ids inteiros, sem repetição', () => {
    expect(idsDeHabilidades([3, 1])).toEqual([3, 1]);
    expect(idsDeHabilidades([])).toEqual([]);
    expect(() => idsDeHabilidades([1, 1])).toThrow(BadRequestException);
    expect(() => idsDeHabilidades([0])).toThrow(BadRequestException);
    expect(() => idsDeHabilidades(['1'])).toThrow(BadRequestException);
    expect(() => idsDeHabilidades('1')).toThrow(BadRequestException);
    expect(() =>
      idsDeHabilidades(Array.from({ length: 11 }, (_, i) => i + 1)),
    ).toThrow(BadRequestException);
  });

  it('busca: corta em 80 caracteres e ignora vazio', () => {
    expect(termoDeBusca('  ')).toBeNull();
    expect(termoDeBusca(undefined)).toBeNull();
    expect(termoDeBusca('x'.repeat(100))).toHaveLength(80);
  });
});

describe('R8: agregação por habilidade (sem alunos)', () => {
  const marca = (
    turmaId: number,
    aulaId: number,
    habilidadeId: number,
    codigo: string,
  ): MarcaBncc => ({
    turmaId,
    aulaId,
    habilidadeId,
    codigo,
    descricao: `Descrição ${codigo}`,
    eixo: 'Competência geral',
  });

  it('soma conclusões e quizzes das turmas, cada par (turma, aula) uma vez', () => {
    const linhas = agregarBncc(
      [
        marca(1, 10, 5, 'CG5'),
        marca(1, 10, 5, 'CG5'),
        marca(1, 11, 5, 'CG5'),
        marca(2, 10, 5, 'CG5'),
        marca(1, 11, 9, 'CG9'),
      ],
      [
        { turmaId: 1, aulaId: 10, concluiram: 4, quizzes: 4, quizSoma: 320 },
        { turmaId: 1, aulaId: 11, concluiram: 2, quizzes: 2, quizSoma: 100 },
        { turmaId: 2, aulaId: 10, concluiram: 1, quizzes: 1, quizSoma: 100 },
      ],
      new Map([
        [1, 4],
        [2, 2],
      ]),
    );
    // CG5: turma 1 (4 alunos × 2 aulas = 8, 6 concluídas) + turma 2 (2 × 1, 1).
    expect(linhas).toEqual([
      {
        habilidadeId: 5,
        codigo: 'CG5',
        descricao: 'Descrição CG5',
        eixo: 'Competência geral',
        aulas: 2,
        conclusao: 70,
        acertoQuiz: 74,
        quizzes: 7,
      },
      {
        habilidadeId: 9,
        codigo: 'CG9',
        descricao: 'Descrição CG9',
        eixo: 'Competência geral',
        aulas: 1,
        conclusao: 50,
        acertoQuiz: 50,
        quizzes: 2,
      },
    ]);
  });

  it('sem alunos ou sem quiz: nulo, não zero; ordena CG2 antes de CG10', () => {
    const linhas = agregarBncc(
      [marca(1, 10, 10, 'CG10'), marca(1, 10, 2, 'CG2')],
      [],
      new Map(),
    );
    expect(linhas.map((l) => l.codigo)).toEqual(['CG2', 'CG10']);
    expect(linhas[0]).toMatchObject({
      aulas: 1,
      conclusao: null,
      acertoQuiz: null,
      quizzes: 0,
    });
  });

  it('conclusão nunca passa de 100% (aluno que saiu da turma depois)', () => {
    const [linha] = agregarBncc(
      [marca(1, 10, 5, 'CG5')],
      [{ turmaId: 1, aulaId: 10, concluiram: 9, quizzes: 0, quizSoma: 0 }],
      new Map([[1, 3]]),
    );
    expect(linha.conclusao).toBe(100);
  });

  it('a saída só tem números e textos do catálogo', () => {
    const [linha] = agregarBncc(
      [marca(1, 10, 5, 'CG5')],
      [{ turmaId: 1, aulaId: 10, concluiram: 1, quizzes: 1, quizSoma: 90 }],
      new Map([[1, 1]]),
    );
    expect(Object.keys(linha).sort()).toEqual([
      'acertoQuiz',
      'aulas',
      'codigo',
      'conclusao',
      'descricao',
      'eixo',
      'habilidadeId',
      'quizzes',
    ]);
  });
});
