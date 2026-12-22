import { Table } from 'typeorm';
import { CreateTurmaDesafio1795132800000 } from './1795132800000-create-turma-desafio';

function runner(existentes: string[] = []) {
  return {
    hasTable: jest.fn((name: string) =>
      Promise.resolve(existentes.includes(name)),
    ),
    createTable: jest.fn(() => Promise.resolve()),
    dropTable: jest.fn(() => Promise.resolve()),
    query: jest.fn(),
  };
}

function criada(r: ReturnType<typeof runner>): Table {
  return (r.createTable.mock.calls[0] as unknown as [Table])[0];
}

describe('CreateTurmaDesafio migration', () => {
  it('cria turma_desafio com semana, meta, status e um desafio válido por semana', async () => {
    const r = runner();
    await new CreateTurmaDesafio1795132800000().up(r as never);
    const tabela = criada(r);
    expect(tabela.name).toBe('turma_desafio');
    const coluna = (nome: string) =>
      tabela.columns.find((c) => c.name === nome)!;
    expect(coluna('status').enum).toEqual([
      'em_andamento',
      'concluido',
      'nao_batido',
      'cancelado',
    ]);
    expect(coluna('semana_inicio').type).toBe('date');
    expect(coluna('semana_inicio').isNullable).toBe(false);
    expect(coluna('semana_ativa').isNullable).toBe(true);
    expect(coluna('comeca_em').isNullable).toBe(false);
    expect(coluna('termina_em').isNullable).toBe(false);
    expect(coluna('concluido_em').isNullable).toBe(true);
    expect(coluna('game_key').length).toBe('40');
    const unico = tabela.indices.find(
      (i) => i.name === 'ux_turma_desafio_semana_ativa',
    )!;
    expect(unico.isUnique).toBe(true);
    expect(unico.columnNames).toEqual(['turma_id', 'semana_ativa']);
    expect(
      tabela.foreignKeys.map((fk) => fk.referencedTableName).sort(),
    ).toEqual(['turma', 'usuario']);
    // Sem colunas de XP ou moedas: a medalha não mexe na economia.
    expect(tabela.columns.some((c) => /xp|moeda|coin/i.test(c.name))).toBe(
      false,
    );
  });

  it('não recria a tabela existente e o down a remove', async () => {
    const r = runner(['turma_desafio']);
    await new CreateTurmaDesafio1795132800000().up(r as never);
    expect(r.createTable).not.toHaveBeenCalled();
    await new CreateTurmaDesafio1795132800000().down(r as never);
    expect(r.dropTable).toHaveBeenCalledWith('turma_desafio');
  });

  it('down sem a tabela não faz nada', async () => {
    const r = runner();
    await new CreateTurmaDesafio1795132800000().down(r as never);
    expect(r.dropTable).not.toHaveBeenCalled();
  });
});
