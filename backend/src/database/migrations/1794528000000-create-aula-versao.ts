import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableColumn,
  TableIndex,
} from 'typeorm';

/**
 * Aulas em etapas e blocos (ADR 0004): versões do documento da aula e as
 * colunas que dizem qual formato a aula usa e qual versão está no ar.
 * Só acrescenta: `pages`, `content_url` e as aulas atuais ficam como estão.
 *
 * `aula.versao_publicada_id` não tem chave estrangeira de propósito: a tabela `aula`
 * ainda passa pelo synchronize, que apagaria uma FK que a entidade não declara.
 * O serviço só aponta para versões publicadas da própria aula.
 */
const VERSAO = new Table({
  name: 'aula_versao',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'aula_id', type: 'int' },
    /** Número sequencial por aula; nulo enquanto for rascunho. */
    { name: 'numero', type: 'int', isNullable: true },
    {
      name: 'status',
      type: 'enum',
      enum: ['rascunho', 'publicada', 'arquivada'],
      default: "'rascunho'",
    },
    { name: 'conteudo', type: 'json' },
    { name: 'revisao', type: 'int', default: 1 },
    { name: 'criado_por_id', type: 'int', isNullable: true },
    { name: 'publicado_por_id', type: 'int', isNullable: true },
    { name: 'publicado_em', type: 'datetime', precision: 6, isNullable: true },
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
      name: 'ux_aula_versao_aula_numero',
      columnNames: ['aula_id', 'numero'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ix_aula_versao_aula_status',
      columnNames: ['aula_id', 'status'],
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_aula_versao_aula',
      columnNames: ['aula_id'],
      referencedTableName: 'aula',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_aula_versao_criado_por',
      columnNames: ['criado_por_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
    {
      name: 'fk_aula_versao_publicado_por',
      columnNames: ['publicado_por_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
  ],
});

export class CreateAulaVersao1794528000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasTable('aula_versao'))) {
      await runner.createTable(VERSAO);
    }
    if (!(await runner.hasColumn('aula', 'formato_conteudo'))) {
      await runner.addColumn(
        'aula',
        new TableColumn({
          name: 'formato_conteudo',
          type: 'enum',
          enum: ['legado', 'blocos'],
          default: "'legado'",
        }),
      );
    }
    if (!(await runner.hasColumn('aula', 'versao_publicada_id'))) {
      await runner.addColumn(
        'aula',
        new TableColumn({
          name: 'versao_publicada_id',
          type: 'int',
          isNullable: true,
        }),
      );
    }
  }

  /** Só reverte enquanto nenhuma aula usar o formato novo. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasColumn('aula', 'formato_conteudo')) {
      const [linha] = (await runner.query(
        "SELECT COUNT(*) AS total FROM `aula` WHERE `formato_conteudo` = 'blocos'",
      )) as { total: number | string }[];
      if (Number(linha?.total ?? 0) > 0) {
        throw new Error(
          'Volte as aulas para o formato legado antes de reverter esta migração.',
        );
      }
    }
    if (await runner.hasColumn('aula', 'versao_publicada_id')) {
      await runner.dropColumn('aula', 'versao_publicada_id');
    }
    if (await runner.hasColumn('aula', 'formato_conteudo')) {
      await runner.dropColumn('aula', 'formato_conteudo');
    }
    if (await runner.hasTable('aula_versao')) {
      await runner.dropTable('aula_versao');
    }
  }
}
