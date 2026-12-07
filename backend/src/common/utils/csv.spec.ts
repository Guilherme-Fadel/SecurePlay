import { celulaCsv, csvCom, toCsv } from './csv';

describe('csv', () => {
  it('neutraliza fórmulas do Excel', () => {
    expect(celulaCsv('=SOMA(A1:A2)')).toBe("'=SOMA(A1:A2)");
    expect(celulaCsv('+55 11 99999-0000')).toBe("'+55 11 99999-0000");
    expect(celulaCsv('@cmd')).toBe("'@cmd");
    expect(celulaCsv('-1')).toBe("'-1");
  });

  it('protege separador, aspas e quebra de linha', () => {
    expect(celulaCsv('a;b')).toBe('"a;b"');
    expect(celulaCsv('diz "oi"')).toBe('"diz ""oi"""');
    expect(celulaCsv('l1\nl2')).toBe('"l1\nl2"');
  });

  it('serializa nulos, datas e objetos', () => {
    expect(celulaCsv(null)).toBe('');
    expect(celulaCsv(new Date('2026-12-04T10:00:00Z'))).toBe(
      '2026-12-04T10:00:00.000Z',
    );
    expect(celulaCsv({ a: 1 })).toBe('"{""a"":1}"');
  });

  it('começa com BOM e usa ponto e vírgula', () => {
    expect(toCsv(['a', 'b'], [[1, 'x']])).toBe('\uFEFFa;b\r\n1;x\r\n');
  });

  it('com vírgula: aspas em células com vírgula e sem BOM quando pedido', () => {
    expect(celulaCsv('Silva, Ana', ',')).toBe('"Silva, Ana"');
    expect(celulaCsv('Silva, Ana')).toBe('Silva, Ana');
    expect(
      csvCom(['a', 'b'], [['=1+1', 'x,y']], { separador: ',', bom: false }),
    ).toBe('a,b\r\n\'=1+1,"x,y"\r\n');
    expect(csvCom(['a'], [], { separador: ',' })).toBe('\uFEFFa\r\n');
  });
});
