import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';
import { PLANO_TURMA } from './1796169600000-plano-aula-turma';

/**
 * P6, biblioteca de planos: o professor escreve o plano uma vez (do módulo ou de
 * uma aula) e vincula nas turmas dele. `plano` guarda o texto; `plano_turma` diz
 * qual plano cada turma usa para cada módulo ou aula (um por alvo na turma).
 * Substitui `plano_aula_turma` (só dados de teste em dez/2026), que é apagada.
 * `plano_aula_versao` (modelos da SecurePlay) fica, sem uso.
 */
const PLANO = new Table({
  name: 'plano',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'empresa_id', type: 'int' },
    { name: 'autor_id', type: 'int', isNullable: true },
    { name: 'tipo', type: 'enum', enum: ['modulo', 'aula'] },
    { name: 'modulo_id', type: 'int' },
    { name: 'aula_id', type: 'int', isNullable: true },
    { name: 'titulo', type: 'varchar', length: '120' },
    /** Documento já validado por `validarPlano`. */
    { name: 'conteudo', type: 'json' },
    /** Sobe a cada salvamento: quem salvar com revisão velha recebe conflito. */
    { name: 'revisao', type: 'int', default: 1 },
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
      name: 'ix_plano_empresa_tipo',
      columnNames: ['empresa_id', 'tipo', 'updated_at'],
    }),
    new TableIndex({ name: 'ix_plano_autor', columnNames: ['autor_id'] }),
  ],
  foreignKeys: [
    {
      name: 'fk_plano_empresa',
      columnNames: ['empresa_id'],
      referencedTableName: 'empresa',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_plano_autor',
      columnNames: ['autor_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
    {
      name: 'fk_plano_modulo',
      columnNames: ['modulo_id'],
      referencedTableName: 'modulo',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_plano_aula',
      columnNames: ['aula_id'],
      referencedTableName: 'aula',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
});

const PLANO_VINCULO = new Table({
  name: 'plano_turma',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'plano_id', type: 'int' },
    { name: 'turma_id', type: 'int' },
    { name: 'tipo', type: 'enum', enum: ['modulo', 'aula'] },
    /** Id do módulo (tipo modulo) ou da aula (tipo aula), copiado do plano. */
    { name: 'alvo_id', type: 'int' },
    { name: 'vinculado_por_id', type: 'int', isNullable: true },
    {
      name: 'created_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
    },
  ],
  indices: [
    new TableIndex({
      name: 'ux_plano_turma_alvo',
      columnNames: ['turma_id', 'tipo', 'alvo_id'],
      isUnique: true,
    }),
    new TableIndex({ name: 'ix_plano_turma_plano', columnNames: ['plano_id'] }),
  ],
  foreignKeys: [
    {
      name: 'fk_plano_turma_plano',
      columnNames: ['plano_id'],
      referencedTableName: 'plano',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_plano_turma_turma',
      columnNames: ['turma_id'],
      referencedTableName: 'turma',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_plano_turma_vinculado_por',
      columnNames: ['vinculado_por_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
  ],
});

export class BibliotecaDePlanos1796256000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(PLANO_TURMA.name))
      await runner.dropTable(PLANO_TURMA.name);
    if (!(await runner.hasTable(PLANO.name))) await runner.createTable(PLANO);
    if (!(await runner.hasTable(PLANO_VINCULO.name)))
      await runner.createTable(PLANO_VINCULO);
  }

  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(PLANO_VINCULO.name))
      await runner.dropTable(PLANO_VINCULO.name);
    if (await runner.hasTable(PLANO.name)) await runner.dropTable(PLANO.name);
    if (!(await runner.hasTable(PLANO_TURMA.name)))
      await runner.createTable(PLANO_TURMA);
  }
}
