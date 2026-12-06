import { Table } from 'typeorm';
import { RelatorioEmail1795478400000 } from './1795478400000-relatorio-email';

function runner(existentes: string[] = []) {
  return {
    hasTable: jest.fn((name: string) =>
      Promise.resolve(existentes.includes(name)),
    ),
    createTable: jest.fn(() => Promise.resolve()),
    dropTable: jest.fn(() => Promise.resolve()),
  };
}

describe('RelatorioEmail migration', () => {
  it('cria relatorio_email_preferencia com chave (usuario_id, tipo), token só como hash e marca do período', async () => {
    const r = runner();
    await new RelatorioEmail1795478400000().up(r as never);
    const tabela = (r.createTable.mock.calls[0] as unknown as [Table])[0];
    expect(tabela.name).toBe('relatorio_email_preferencia');
    const coluna = (nome: string) =>
      tabela.columns.find((c) => c.name === nome)!;
    expect(
      tabela.columns.filter((c) => c.isPrimary).map((c) => c.name),
    ).toEqual(['usuario_id', 'tipo']);
    expect(coluna('tipo').enum).toEqual(['semanal_professor', 'mensal_escola']);
    expect(coluna('ativo').default).toBe(1);
    expect(coluna('descadastro_token_hash').length).toBe('64');
    expect(coluna('ultimo_periodo').isNullable).toBe(true);
    expect(tabela.columns.some((c) => c.name === 'descadastro_token')).toBe(
      false,
    );
    const unico = tabela.indices.find(
      (i) => i.name === 'ux_relatorio_email_descadastro',
    )!;
    expect(unico.isUnique).toBe(true);
    expect(tabela.foreignKeys[0]).toMatchObject({
      referencedTableName: 'usuario',
      onDelete: 'CASCADE',
    });
    // Sem collation ascii_general_ci (não suportada no TiDB).
    expect(JSON.stringify(tabela)).not.toMatch(/ascii_general_ci/);
  });

  it('não recria a tabela existente e o down a remove', async () => {
    const r = runner(['relatorio_email_preferencia']);
    await new RelatorioEmail1795478400000().up(r as never);
    expect(r.createTable).not.toHaveBeenCalled();
    await new RelatorioEmail1795478400000().down(r as never);
    expect(r.dropTable).toHaveBeenCalledWith('relatorio_email_preferencia');
  });
});
