import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * Certificado de conclusão de módulo (P9). Tabela nova, fora do synchronize;
 * nenhuma tabela existente muda.
 *
 * - Um certificado por aluno e módulo (`ux_certificado_usuario_modulo`): a emissão
 *   é idempotente mesmo com cliques ou requisições simultâneas.
 * - `codigo` é o código público de verificação (`SP-XXXXX-XXXXX`), único.
 * - Nome do aluno, turma, escola e título do módulo são retrato da emissão: mudar
 *   o nome depois não altera o certificado já emitido.
 * - Conta excluída apaga os certificados (FK ON DELETE CASCADE). A anonimização da
 *   LGPD também apaga (LgpdService), porque a conta anonimizada continua existindo.
 * - `modulo_id` sem chave estrangeira de propósito: o certificado guarda o título e
 *   continua verificável mesmo que o módulo saia do catálogo.
 */
const CERTIFICADO = new Table({
  name: 'certificado',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'usuario_id', type: 'int' },
    { name: 'modulo_id', type: 'int' },
    { name: 'codigo', type: 'varchar', length: '16' },
    { name: 'nome_aluno', type: 'varchar', length: '100' },
    { name: 'turma_nome', type: 'varchar', length: '80', isNullable: true },
    { name: 'escola_nome', type: 'varchar', length: '100', isNullable: true },
    { name: 'modulo_titulo', type: 'varchar', length: '150' },
    { name: 'concluido_em', type: 'datetime', precision: 6 },
    {
      name: 'emitido_em',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
    },
    { name: 'revogado_em', type: 'datetime', precision: 6, isNullable: true },
  ],
  indices: [
    new TableIndex({
      name: 'ux_certificado_usuario_modulo',
      columnNames: ['usuario_id', 'modulo_id'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ux_certificado_codigo',
      columnNames: ['codigo'],
      isUnique: true,
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_certificado_usuario',
      columnNames: ['usuario_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
});

export class CreateCertificado1795219200000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(CERTIFICADO.name)) return;
    await runner.createTable(CERTIFICADO);
  }

  /** Apaga os certificados emitidos: perda irreversível, somente após backup. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(CERTIFICADO.name))
      await runner.dropTable(CERTIFICADO.name);
  }
}
