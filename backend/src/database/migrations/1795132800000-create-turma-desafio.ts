import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * Desafio da semana da turma: um jogo do arcade e uma meta de partidas
 * concluídas pela turma entre segunda 00:00 e domingo 23:59:59 (Brasília).
 * O progresso vem de `arcade_run`; aqui fica só o desafio e o resultado
 * (`concluido` = medalha da turma). `semana_ativa` repete `semana_inicio`
 * enquanto o desafio não é cancelado e fica `NULL` depois: o índice único
 * (turma, semana_ativa) garante no máximo um desafio válido por semana e
 * ainda deixa criar outro no lugar de um cancelado. Não mexe em XP nem moedas.
 */
const TABELA_TURMA_DESAFIO = new Table({
  name: 'turma_desafio',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'turma_id', type: 'int' },
    { name: 'criado_por', type: 'int' },
    { name: 'game_key', type: 'varchar', length: '40' },
    { name: 'meta', type: 'smallint', unsigned: true },
    { name: 'semana_inicio', type: 'date' },
    { name: 'semana_ativa', type: 'date', isNullable: true },
    { name: 'comeca_em', type: 'datetime', isNullable: false },
    { name: 'termina_em', type: 'datetime', isNullable: false },
    {
      name: 'status',
      type: 'enum',
      enum: ['em_andamento', 'concluido', 'nao_batido', 'cancelado'],
      default: "'em_andamento'",
    },
    { name: 'concluido_em', type: 'datetime', isNullable: true },
    { name: 'total_final', type: 'smallint', unsigned: true, isNullable: true },
    { name: 'aviso_inicio_em', type: 'datetime', isNullable: true },
    { name: 'aviso_conclusao_em', type: 'datetime', isNullable: true },
    {
      name: 'created_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
    },
    {
      name: 'updated_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
      onUpdate: 'CURRENT_TIMESTAMP(6)',
    },
  ],
  indices: [
    new TableIndex({
      name: 'ux_turma_desafio_semana_ativa',
      columnNames: ['turma_id', 'semana_ativa'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ix_turma_desafio_turma_semana',
      columnNames: ['turma_id', 'semana_inicio'],
    }),
    new TableIndex({
      name: 'ix_turma_desafio_status_termina',
      columnNames: ['status', 'termina_em'],
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_turma_desafio_turma',
      columnNames: ['turma_id'],
      referencedTableName: 'turma',
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
    },
    {
      name: 'fk_turma_desafio_autor',
      columnNames: ['criado_por'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
    },
  ],
});

export class CreateTurmaDesafio1795132800000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(TABELA_TURMA_DESAFIO.name)) return;
    await runner.createTable(TABELA_TURMA_DESAFIO);
  }

  /** Apaga os desafios e as medalhas das turmas: perda irreversível, somente após backup. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(TABELA_TURMA_DESAFIO.name))
      await runner.dropTable(TABELA_TURMA_DESAFIO.name);
  }
}
