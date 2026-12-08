import { Table, TableColumn } from 'typeorm';
import { LoginExterno1796083200000 } from './1796083200000-login-externo';

function runner(tabelas: string[] = [], colunas: string[] = []) {
  return {
    hasTable: jest.fn((nome: string) =>
      Promise.resolve(tabelas.includes(nome)),
    ),
    hasColumn: jest.fn((tabela: string, coluna: string) =>
      Promise.resolve(colunas.includes(`${tabela}.${coluna}`)),
    ),
    createTable: jest.fn(() => Promise.resolve()),
    dropTable: jest.fn(() => Promise.resolve()),
    addColumn: jest.fn(() => Promise.resolve()),
    dropColumn: jest.fn(() => Promise.resolve()),
  };
}

describe('LoginExterno migration', () => {
  it('cria o vínculo com sub único por provedor, um vínculo por conta e cascata', async () => {
    const r = runner();
    await new LoginExterno1796083200000().up(r as never);
    const tabela = (r.createTable.mock.calls[0] as unknown as [Table])[0];
    expect(tabela.name).toBe('usuario_login_externo');
    expect(tabela.uniques.map((u) => u.columnNames)).toEqual([
      ['provedor', 'sub'],
      ['usuario_id', 'provedor'],
    ]);
    expect(tabela.foreignKeys[0]).toMatchObject({
      referencedTableName: 'usuario',
      onDelete: 'CASCADE',
    });
    expect(tabela.columns.map((c) => c.name)).toEqual([
      'id',
      'usuario_id',
      'provedor',
      'sub',
      'email',
      'criado_em',
      'ultimo_uso_em',
    ]);
    const coluna = r.addColumn.mock.calls[0] as unknown as [
      string,
      TableColumn,
    ];
    expect(coluna[0]).toBe('empresa');
    expect(coluna[1]).toMatchObject({
      name: 'dominios_google',
      type: 'json',
      isNullable: true,
    });
    expect(JSON.stringify(tabela)).not.toMatch(/ascii_general_ci/);
  });

  it('é idempotente e o down desfaz tudo', async () => {
    const r = runner(['usuario_login_externo'], ['empresa.dominios_google']);
    const migracao = new LoginExterno1796083200000();
    await migracao.up(r as never);
    expect(r.createTable).not.toHaveBeenCalled();
    expect(r.addColumn).not.toHaveBeenCalled();
    await migracao.down(r as never);
    expect(r.dropColumn).toHaveBeenCalledWith('empresa', 'dominios_google');
    expect(r.dropTable).toHaveBeenCalledWith('usuario_login_externo');
  });
});
