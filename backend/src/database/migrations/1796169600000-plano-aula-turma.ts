import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * P6, plano da turma: o professor (e a coordenação/direção) adapta o plano de aula
 * de um módulo para uma turma. Um plano por turma e módulo; sem ele, a turma vê o
 * plano publicado pela SecurePlay (`plano_aula_versao`). Só tabela nova.
 */
export const PLANO_TURMA = new Table({
  name: 'plano_aula_turma',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'turma_id', type: 'int' },
    { name: 'modulo_id', type: 'int' },
    /** Documento já validado por `validarPlano` (mesmo formato do plano da SecurePlay). */
    { name: 'conteudo', type: 'json' },
    /** Sobe a cada salvamento: quem salvar com revisão velha recebe conflito. */
    { name: 'revisao', type: 'int', default: 1 },
    { name: 'criado_por_id', type: 'int', isNullable: true },
    { name: 'atualizado_por_id', type: 'int', isNullable: true },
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
      name: 'ux_plano_aula_turma_turma_modulo',
      columnNames: ['turma_id', 'modulo_id'],
      isUnique: true,
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_plano_aula_turma_turma',
      columnNames: ['turma_id'],
      referencedTableName: 'turma',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_plano_aula_turma_modulo',
      columnNames: ['modulo_id'],
      referencedTableName: 'modulo',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_plano_aula_turma_criado_por',
      columnNames: ['criado_por_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
    {
      name: 'fk_plano_aula_turma_atualizado_por',
      columnNames: ['atualizado_por_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
  ],
});

export class PlanoAulaTurma1796169600000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasTable(PLANO_TURMA.name)))
      await runner.createTable(PLANO_TURMA);
  }

  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(PLANO_TURMA.name))
      await runner.dropTable(PLANO_TURMA.name);
  }
}
