import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * Modo ao vivo em sala (J5). A sala, as respostas e o placar em andamento vivem no
 * Redis (TTL de 2 h); aqui fica só o resultado de cada sala encerrada: as perguntas
 * com a distribuição das respostas (JSON) e a pontuação final de cada aluno.
 * `chave` é o id da sala no Redis e torna o encerramento idempotente.
 * Não mexe em XP nem moedas.
 */
const TABELA_SALA = new Table({
  name: 'sala_ao_vivo',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'chave', type: 'char', length: '36' },
    { name: 'turma_id', type: 'int' },
    { name: 'criado_por', type: 'int' },
    { name: 'fonte', type: 'enum', enum: ['aula', 'banco'] },
    { name: 'fonte_id', type: 'int' },
    { name: 'fonte_titulo', type: 'varchar', length: '150' },
    { name: 'tempo_pergunta', type: 'tinyint', unsigned: true },
    { name: 'total_perguntas', type: 'tinyint', unsigned: true },
    { name: 'participantes', type: 'tinyint', unsigned: true },
    { name: 'perguntas', type: 'json' },
    { name: 'iniciada_em', type: 'datetime' },
    { name: 'encerrada_em', type: 'datetime' },
    {
      name: 'created_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
    },
  ],
  indices: [
    new TableIndex({
      name: 'ux_sala_ao_vivo_chave',
      columnNames: ['chave'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ix_sala_ao_vivo_turma_encerrada',
      columnNames: ['turma_id', 'encerrada_em'],
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_sala_ao_vivo_turma',
      columnNames: ['turma_id'],
      referencedTableName: 'turma',
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
    },
    {
      name: 'fk_sala_ao_vivo_autor',
      columnNames: ['criado_por'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
    },
  ],
});

const TABELA_RESULTADO = new Table({
  name: 'sala_ao_vivo_resultado',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'sala_id', type: 'int' },
    { name: 'usuario_id', type: 'int' },
    { name: 'apelido', type: 'varchar', length: '40' },
    { name: 'posicao', type: 'smallint', unsigned: true },
    { name: 'pontos', type: 'int', unsigned: true },
    { name: 'acertos', type: 'tinyint', unsigned: true },
    { name: 'respondidas', type: 'tinyint', unsigned: true },
  ],
  indices: [
    new TableIndex({
      name: 'ux_sala_ao_vivo_resultado_aluno',
      columnNames: ['sala_id', 'usuario_id'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ix_sala_ao_vivo_resultado_usuario',
      columnNames: ['usuario_id'],
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_sala_ao_vivo_resultado_sala',
      columnNames: ['sala_id'],
      referencedTableName: 'sala_ao_vivo',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_sala_ao_vivo_resultado_usuario',
      columnNames: ['usuario_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
});

export class CreateSalaAoVivo1795564800000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasTable(TABELA_SALA.name)))
      await runner.createTable(TABELA_SALA);
    if (!(await runner.hasTable(TABELA_RESULTADO.name)))
      await runner.createTable(TABELA_RESULTADO);
  }

  /** Apaga o histórico das salas ao vivo: perda irreversível, somente após backup. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(TABELA_RESULTADO.name))
      await runner.dropTable(TABELA_RESULTADO.name);
    if (await runner.hasTable(TABELA_SALA.name))
      await runner.dropTable(TABELA_SALA.name);
  }
}
