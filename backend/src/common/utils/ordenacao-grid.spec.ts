import {
  aplicarOrdenacaoDaGrid,
  orderByDaGrid,
  ordenacaoDaGrid,
} from './ordenacao-grid';

const colunas = { nome: 'u.name', acesso: ['u.last_seen_at', 'u.id'] };

describe('ordenação pelo cabeçalho da grid', () => {
  it('aceita só colunas da lista branca e direções conhecidas', () => {
    expect(
      ordenacaoDaGrid({ ordenar: 'nome', direcao: 'asc' }, colunas),
    ).toEqual({ expressoes: ['u.name'], direcao: 'ASC' });
    expect(ordenacaoDaGrid({ ordenar: 'nome', direcao: 'x' }, colunas)).toEqual(
      {
        expressoes: ['u.name'],
        direcao: 'DESC',
      },
    );
    expect(ordenacaoDaGrid({ ordenar: 'u.password' }, colunas)).toBeNull();
    expect(ordenacaoDaGrid({ ordenar: 'toString' }, colunas)).toBeNull();
    expect(ordenacaoDaGrid({ ordenar: ['nome'] }, colunas)).toBeNull();
    expect(ordenacaoDaGrid(undefined, colunas)).toBeNull();
  });

  it('aplica a coluna e o desempate na mesma direção', () => {
    const query = { orderBy: jest.fn(), addOrderBy: jest.fn() };
    expect(
      aplicarOrdenacaoDaGrid(
        query as never,
        { ordenar: 'acesso', direcao: 'desc' },
        colunas,
        'u.id',
      ),
    ).toBe(true);
    // DESC: vazios já ficam no fim no MySQL, sem o IS NULL (que impediria usar índice).
    expect(query.orderBy).toHaveBeenCalledWith('u.last_seen_at', 'DESC');
    expect(query.addOrderBy.mock.calls).toEqual([
      ['u.id', 'DESC'],
      ['u.id', 'DESC'],
    ]);
    aplicarOrdenacaoDaGrid(
      query as never,
      { ordenar: 'nome', direcao: 'asc' },
      colunas,
      'u.id',
    );
    expect(query.orderBy).toHaveBeenLastCalledWith('(u.name) IS NULL', 'ASC');
    expect(
      aplicarOrdenacaoDaGrid(query as never, { ordenar: 'x' }, colunas, 'u.id'),
    ).toBe(false);
  });

  it('monta o ORDER BY de SQL puro só pela lista branca', () => {
    expect(
      orderByDaGrid({ ordenar: 'nome', direcao: 'asc' }, colunas, 'u.id'),
    ).toBe('(u.name) IS NULL ASC, u.name ASC, u.id ASC');
    expect(orderByDaGrid({ ordenar: '1; --' }, colunas, 'u.id')).toBeNull();
  });
});
