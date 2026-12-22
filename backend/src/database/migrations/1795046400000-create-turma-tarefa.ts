import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * Tarefas com prazo da turma (aula ou jogo). A conclusão de cada aluno não é
 * gravada aqui: vem de `usuario_aula` e de `arcade_run`. `aviso_inicio_em` e
 * `lembrete_prazo` controlam os avisos do sino (início da tarefa e "vence
 * amanhã" para o prazo vigente). Tabela fora do synchronize; nada existente muda.
 */
const TABELA_TURMA_TAREFA = new Table({
  name: 'turma_tarefa',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'turma_id', type: 'int' },
    { name: 'criada_por', type: 'int' },
    { name: 'tipo', type: 'enum', enum: ['aula', 'jogo'] },
    { name: 'aula_id', type: 'int', isNullable: true },
    { name: 'game_key', type: 'varchar', length: '40', isNullable: true },
    { name: 'titulo', type: 'varchar', length: '120', isNullable: true },
    { name: 'instrucao', type: 'varchar', length: '280', isNullable: true },
    { name: 'comeca_em', type: 'datetime', isNullable: false },
    { name: 'prazo', type: 'datetime', isNullable: false },
    {
      name: 'status',
      type: 'enum',
      enum: ['aberta', 'cancelada'],
      default: "'aberta'",
    },
    { name: 'aviso_inicio_em', type: 'datetime', isNullable: true },
    { name: 'lembrete_prazo', type: 'datetime', isNullable: true },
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
      name: 'ix_turma_tarefa_turma_prazo',
      columnNames: ['turma_id', 'prazo'],
    }),
    new TableIndex({
      name: 'ix_turma_tarefa_status_prazo',
      columnNames: ['status', 'prazo'],
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_turma_tarefa_turma',
      columnNames: ['turma_id'],
      referencedTableName: 'turma',
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
    },
    {
      name: 'fk_turma_tarefa_autor',
      columnNames: ['criada_por'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
    },
    {
      name: 'fk_turma_tarefa_aula',
      columnNames: ['aula_id'],
      referencedTableName: 'aula',
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
    },
  ],
});

export class CreateTurmaTarefa1795046400000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(TABELA_TURMA_TAREFA.name)) return;
    await runner.createTable(TABELA_TURMA_TAREFA);
  }

  /** Apaga as tarefas das turmas: perda irreversível, somente após backup. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(TABELA_TURMA_TAREFA.name))
      await runner.dropTable(TABELA_TURMA_TAREFA.name);
  }
}
