import { BadRequestException } from '@nestjs/common';
import {
  LIMITE_LINHAS_PDF,
  formatoDeExportacao,
  pdfDeTabela,
} from './pdf-tabela';
import { textoDaCelula } from './pdf-texto';

describe('formatoDeExportacao', () => {
  it('sem formato ou csv = CSV; pdf = PDF', () => {
    expect(formatoDeExportacao(undefined)).toBe('csv');
    expect(formatoDeExportacao('')).toBe('csv');
    expect(formatoDeExportacao('csv')).toBe('csv');
    expect(formatoDeExportacao('pdf')).toBe('pdf');
  });

  it('recusa qualquer outro valor, inclusive lista', () => {
    expect(() => formatoDeExportacao('xlsx')).toThrow(BadRequestException);
    expect(() => formatoDeExportacao(['pdf', 'csv'])).toThrow(
      BadRequestException,
    );
  });
});

describe('textoDaCelula', () => {
  it('datas no horário de Brasília e dias em dd/mm/aaaa', () => {
    expect(textoDaCelula(new Date('2026-12-16T13:05:00Z'))).toBe(
      '16/12/2026 10:05',
    );
    expect(textoDaCelula('2026-12-16T13:05:00.000Z')).toBe('16/12/2026 10:05');
    expect(textoDaCelula('2026-12-01')).toBe('01/12/2026');
  });

  it('vazio vira travessão; booleano, número e objeto legíveis', () => {
    expect(textoDaCelula(null)).toBe('–');
    expect(textoDaCelula('')).toBe('–');
    expect(textoDaCelula(true)).toBe('sim');
    expect(textoDaCelula(12.5)).toBe('12,5');
    expect(
      textoDaCelula({ tipo: 'usuarios', periodo: { de: '2026-12-01' } }),
    ).toBe('tipo: usuarios · periodo.de: 01/12/2026');
  });

  it('tira o que a fonte não desenha e limita o tamanho', () => {
    expect(textoDaCelula('Ana 😀 Ñunes')).toBe('Ana  Ñunes');
    expect(textoDaCelula('x'.repeat(1000))).toHaveLength(400);
  });
});

describe('pdfDeTabela', () => {
  const tabela = {
    titulo: 'Turma 6º ano A',
    contexto: ['Escola Teste'],
    cabecalho: ['Aluno', 'XP'],
    linhas: [
      ['Ana', 10],
      ['=HYPERLINK("x")', 20],
    ],
  };

  it('gera um PDF válido', async () => {
    const pdf = await pdfDeTabela(tabela);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.subarray(-6).toString()).toContain('%%EOF');
  });

  it('tabela vazia e tabela acima do limite também geram o arquivo', async () => {
    const vazio = await pdfDeTabela({ ...tabela, linhas: [] });
    expect(vazio.subarray(0, 5).toString()).toBe('%PDF-');
    const grande = await pdfDeTabela({
      ...tabela,
      linhas: Array.from({ length: LIMITE_LINHAS_PDF + 5 }, (_, i) => [
        `Aluno ${i}`,
        i,
      ]),
    });
    expect(grande.subarray(0, 5).toString()).toBe('%PDF-');
  }, 30000);
});
