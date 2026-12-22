import { Table } from 'typeorm';
import { CreateTurmaTarefa1795046400000 } from './1795046400000-create-turma-tarefa';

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

describe('CreateTurmaTarefa migration', () => {
  it('cria turma_tarefa com prazo obrigatório e índice por turma e prazo', async () => {
    const r = runner();
    await new CreateTurmaTarefa1795046400000().up(r as never);
    const tabela = criada(r);
    expect(tabela.name).toBe('turma_tarefa');
    const coluna = (nome: string) =>
      tabela.columns.find((c) => c.name === nome)!;
    expect(coluna('prazo').isNullable).toBe(false);
    expect(coluna('prazo').default).toBeUndefined();
    expect(coluna('comeca_em').isNullable).toBe(false);
    expect(coluna('tipo').enum).toEqual(['aula', 'jogo']);
    expect(coluna('status').enum).toEqual(['aberta', 'cancelada']);
    expect(coluna('instrucao').length).toBe('280');
    expect(coluna('aula_id').isNullable).toBe(true);
    expect(coluna('game_key').isNullable).toBe(true);
    expect(tabela.indices.map((i) => [i.name, i.columnNames])).toContainEqual([
      'ix_turma_tarefa_turma_prazo',
      ['turma_id', 'prazo'],
    ]);
    expect(
      tabela.foreignKeys.map((fk) => fk.referencedTableName).sort(),
    ).toEqual(['aula', 'turma', 'usuario']);
  });

  it('não recria a tabela existente e o down a remove', async () => {
    const r = runner(['turma_tarefa']);
    await new CreateTurmaTarefa1795046400000().up(r as never);
    expect(r.createTable).not.toHaveBeenCalled();
    await new CreateTurmaTarefa1795046400000().down(r as never);
    expect(r.dropTable).toHaveBeenCalledWith('turma_tarefa');
  });

  it('down sem a tabela não faz nada', async () => {
    const r = runner();
    await new CreateTurmaTarefa1795046400000().down(r as never);
    expect(r.dropTable).not.toHaveBeenCalled();
  });
});
