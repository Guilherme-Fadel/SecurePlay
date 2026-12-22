import { Table } from 'typeorm';
import { CreateSalaAoVivo1795564800000 } from './1795564800000-create-sala-ao-vivo';

function runner(existentes: string[] = []) {
  return {
    hasTable: jest.fn((name: string) =>
      Promise.resolve(existentes.includes(name)),
    ),
    createTable: jest.fn(() => Promise.resolve()),
    dropTable: jest.fn(() => Promise.resolve()),
  };
}

function criadas(r: ReturnType<typeof runner>): Table[] {
  return (r.createTable.mock.calls as unknown as [Table][]).map((c) => c[0]);
}

describe('CreateSalaAoVivo migration', () => {
  it('cria a sala (chave única, turma, fonte) e o resultado por aluno', async () => {
    const r = runner();
    await new CreateSalaAoVivo1795564800000().up(r as never);
    const [sala, resultado] = criadas(r);
    expect(sala.name).toBe('sala_ao_vivo');
    expect(resultado.name).toBe('sala_ao_vivo_resultado');
    const chave = sala.indices.find((i) => i.name === 'ux_sala_ao_vivo_chave')!;
    expect(chave.isUnique).toBe(true);
    expect(sala.columns.find((c) => c.name === 'fonte')!.enum).toEqual([
      'aula',
      'banco',
    ]);
    expect(sala.columns.find((c) => c.name === 'perguntas')!.type).toBe('json');
    const unico = resultado.indices.find(
      (i) => i.name === 'ux_sala_ao_vivo_resultado_aluno',
    )!;
    expect(unico.isUnique).toBe(true);
    expect(unico.columnNames).toEqual(['sala_id', 'usuario_id']);
    const fkSala = resultado.foreignKeys.find(
      (fk) => fk.referencedTableName === 'sala_ao_vivo',
    )!;
    expect(fkSala.onDelete).toBe('CASCADE');
    // Sem XP nem moedas: o modo ao vivo não mexe na economia.
    for (const tabela of [sala, resultado])
      expect(tabela.columns.some((c) => /xp|moeda|coin/i.test(c.name))).toBe(
        false,
      );
    // Sem collation ascii (TiDB): nenhuma coluna define collation própria.
    for (const tabela of [sala, resultado])
      expect(tabela.columns.every((c) => !c.collation)).toBe(true);
  });

  it('não recria tabelas existentes e o down remove o resultado antes da sala', async () => {
    const r = runner(['sala_ao_vivo', 'sala_ao_vivo_resultado']);
    await new CreateSalaAoVivo1795564800000().up(r as never);
    expect(r.createTable).not.toHaveBeenCalled();
    await new CreateSalaAoVivo1795564800000().down(r as never);
    expect(r.dropTable.mock.calls).toEqual([
      ['sala_ao_vivo_resultado'],
      ['sala_ao_vivo'],
    ]);
  });

  it('down sem as tabelas não faz nada', async () => {
    const r = runner();
    await new CreateSalaAoVivo1795564800000().down(r as never);
    expect(r.dropTable).not.toHaveBeenCalled();
  });
});
