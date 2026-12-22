import { Table, TableColumn } from 'typeorm';
import { ArcadeNivelAdaptativo1795651200000 } from './1795651200000-arcade-nivel-adaptativo';

function runner(tabelas: string[], colunas: string[] = []) {
  return {
    hasTable: jest.fn((nome: string) =>
      Promise.resolve(tabelas.includes(nome)),
    ),
    hasColumn: jest.fn((tabela: string, coluna: string) =>
      Promise.resolve(colunas.includes(`${tabela}.${coluna}`)),
    ),
    addColumn: jest.fn(() => Promise.resolve()),
    dropColumn: jest.fn(() => Promise.resolve()),
    createTable: jest.fn(() => Promise.resolve()),
    dropTable: jest.fn(() => Promise.resolve()),
  };
}

describe('ArcadeNivelAdaptativo migration', () => {
  it('adiciona faixa e travas na turma, dificuldade na partida e a tabela de níveis', async () => {
    const r = runner(['turma', 'arcade_run']);
    await new ArcadeNivelAdaptativo1795651200000().up(r as never);
    const adicionadas = (
      r.addColumn.mock.calls as unknown as Array<[string, TableColumn]>
    ).map(([tabela, coluna]) => ({ tabela, coluna }));
    expect(
      adicionadas.map(({ tabela, coluna }) => `${tabela}.${coluna.name}`),
    ).toEqual([
      'turma.faixa_etaria',
      'turma.nivel_jogos',
      'turma.niveis_jogos',
      'arcade_run.dificuldade',
    ]);
    const faixa = adicionadas[0].coluna;
    // Turmas existentes ficam em 9 a 10 anos.
    expect(faixa.default).toBe("'9-10'");
    expect(faixa.isNullable).toBe(false);
    expect(adicionadas[1].coluna.isNullable).toBe(true);

    const tabela = (r.createTable.mock.calls[0] as unknown as [Table])[0];
    expect(tabela.name).toBe('arcade_nivel_aluno');
    expect(
      tabela.columns.filter((c) => c.isPrimary).map((c) => c.name),
    ).toEqual(['usuario_id', 'game_key']);
    expect(tabela.columns.map((c) => c.name)).toEqual([
      'usuario_id',
      'game_key',
      'nivel',
      'historico',
      'updated_at',
    ]);
    expect(tabela.foreignKeys[0]).toMatchObject({
      referencedTableName: 'usuario',
      onDelete: 'CASCADE',
    });
    // Sem collation ascii_general_ci (não suportada no TiDB) e sem data de nascimento.
    const tudo = JSON.stringify([tabela, adicionadas]);
    expect(tudo).not.toMatch(/ascii_general_ci/);
    expect(tudo).not.toMatch(/nasc|birth|idade/);
  });

  it('é idempotente e o down desfaz em ordem inversa', async () => {
    const r = runner(
      ['turma', 'arcade_run', 'arcade_nivel_aluno'],
      [
        'turma.faixa_etaria',
        'turma.nivel_jogos',
        'turma.niveis_jogos',
        'arcade_run.dificuldade',
      ],
    );
    const migracao = new ArcadeNivelAdaptativo1795651200000();
    await migracao.up(r as never);
    expect(r.addColumn).not.toHaveBeenCalled();
    expect(r.createTable).not.toHaveBeenCalled();
    await migracao.down(r as never);
    expect(r.dropTable).toHaveBeenCalledWith('arcade_nivel_aluno');
    expect(
      (r.dropColumn.mock.calls as unknown as string[][]).map(
        ([t, c]) => `${t}.${c}`,
      ),
    ).toEqual([
      'arcade_run.dificuldade',
      'turma.niveis_jogos',
      'turma.nivel_jogos',
      'turma.faixa_etaria',
    ]);
  });

  it('sem as tabelas antigas (fixtures parciais) só cria a tabela nova', async () => {
    const r = runner([]);
    await new ArcadeNivelAdaptativo1795651200000().up(r as never);
    expect(r.addColumn).not.toHaveBeenCalled();
    expect(r.createTable).toHaveBeenCalledTimes(1);
  });
});
