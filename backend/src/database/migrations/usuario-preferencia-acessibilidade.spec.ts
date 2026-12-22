import { Table } from 'typeorm';
import { UsuarioPreferenciaAcessibilidade1795737600000 } from './1795737600000-usuario-preferencia-acessibilidade';

function runner(existentes: string[] = []) {
  return {
    hasTable: jest.fn((name: string) =>
      Promise.resolve(existentes.includes(name)),
    ),
    createTable: jest.fn(() => Promise.resolve()),
    dropTable: jest.fn(() => Promise.resolve()),
  };
}

describe('UsuarioPreferenciaAcessibilidade migration', () => {
  it('cria a tabela com uma linha por conta, tudo desligado por padrão e cascata no usuário', async () => {
    const r = runner();
    await new UsuarioPreferenciaAcessibilidade1795737600000().up(r as never);
    const tabela = (r.createTable.mock.calls[0] as unknown as [Table])[0];
    expect(tabela.name).toBe('usuario_preferencia_acessibilidade');
    expect(
      tabela.columns.filter((c) => c.isPrimary).map((c) => c.name),
    ).toEqual(['usuario_id']);
    const coluna = (nome: string) =>
      tabela.columns.find((c) => c.name === nome)!;
    expect(coluna('texto')).toMatchObject({ unsigned: true, default: 0 });
    for (const nome of [
      'alto_contraste',
      'menos_animacoes',
      'fonte_leitura',
      'leitura_voz',
    ])
      expect(coluna(nome).default).toBe(0);
    expect(tabela.foreignKeys[0]).toMatchObject({
      referencedTableName: 'usuario',
      onDelete: 'CASCADE',
    });
    // Sem collation ascii_general_ci (não suportada no TiDB).
    expect(JSON.stringify(tabela)).not.toMatch(/ascii_general_ci/);
  });

  it('não recria a tabela existente e o down a remove', async () => {
    const r = runner(['usuario_preferencia_acessibilidade']);
    const migracao = new UsuarioPreferenciaAcessibilidade1795737600000();
    await migracao.up(r as never);
    expect(r.createTable).not.toHaveBeenCalled();
    await migracao.down(r as never);
    expect(r.dropTable).toHaveBeenCalledWith(
      'usuario_preferencia_acessibilidade',
    );
  });
});
