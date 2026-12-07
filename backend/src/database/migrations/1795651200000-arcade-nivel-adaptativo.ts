import { MigrationInterface, QueryRunner, Table, TableColumn } from 'typeorm';

/**
 * Dificuldade adaptativa do arcade (J8).
 *
 * `turma.faixa_etaria` ('6-8' | '9-10'): faixa da turma, editada pela gestão. Turmas
 * existentes ficam em '9-10' (o jogo de hoje). Não guardamos idade nem nascimento.
 * `turma.nivel_jogos` (NULL | 1 | 2 | 3): trava de nível para todos os jogos da turma.
 * `turma.niveis_jogos` (JSON { slug: 1 | 2 | 3 }): trava por jogo; vale mais que a geral.
 *
 * `arcade_nivel_aluno`: nível do aluno por jogo (1 fácil, 2 médio, 3 difícil) e as últimas
 * 5 partidas concluídas ({ run, acerto, nivel }). Conta excluída leva as linhas (CASCADE).
 *
 * `arcade_run.dificuldade` (JSON { nivel, faixa, travado }): nível com que a partida foi
 * sorteada no servidor. Nula em partidas anteriores à migração.
 */
const NIVEL_ALUNO = new Table({
  name: 'arcade_nivel_aluno',
  columns: [
    { name: 'usuario_id', type: 'int', isPrimary: true },
    { name: 'game_key', type: 'varchar', length: '40', isPrimary: true },
    { name: 'nivel', type: 'tinyint', unsigned: true },
    { name: 'historico', type: 'json' },
    {
      name: 'updated_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
      onUpdate: 'CURRENT_TIMESTAMP(6)',
    },
  ],
  foreignKeys: [
    {
      name: 'fk_arcade_nivel_aluno_usuario',
      columnNames: ['usuario_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
});

const COLUNAS_TURMA = [
  new TableColumn({
    name: 'faixa_etaria',
    type: 'varchar',
    length: '5',
    default: "'9-10'",
  }),
  new TableColumn({
    name: 'nivel_jogos',
    type: 'tinyint',
    unsigned: true,
    isNullable: true,
  }),
  new TableColumn({ name: 'niveis_jogos', type: 'json', isNullable: true }),
];

const DIFICULDADE_RUN = new TableColumn({
  name: 'dificuldade',
  type: 'json',
  isNullable: true,
});

export class ArcadeNivelAdaptativo1795651200000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable('turma'))
      for (const coluna of COLUNAS_TURMA)
        if (!(await runner.hasColumn('turma', coluna.name)))
          await runner.addColumn('turma', coluna);
    if (
      (await runner.hasTable('arcade_run')) &&
      !(await runner.hasColumn('arcade_run', DIFICULDADE_RUN.name))
    )
      await runner.addColumn('arcade_run', DIFICULDADE_RUN);
    if (!(await runner.hasTable(NIVEL_ALUNO.name)))
      await runner.createTable(NIVEL_ALUNO);
  }

  /** Perde os níveis dos alunos, as travas e a faixa das turmas: só após backup. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(NIVEL_ALUNO.name))
      await runner.dropTable(NIVEL_ALUNO.name);
    if (
      (await runner.hasTable('arcade_run')) &&
      (await runner.hasColumn('arcade_run', DIFICULDADE_RUN.name))
    )
      await runner.dropColumn('arcade_run', DIFICULDADE_RUN.name);
    if (await runner.hasTable('turma'))
      for (const coluna of [...COLUNAS_TURMA].reverse())
        if (await runner.hasColumn('turma', coluna.name))
          await runner.dropColumn('turma', coluna.name);
  }
}
