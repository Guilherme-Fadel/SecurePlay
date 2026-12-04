import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Recuperação do MFA pela gestão da plataforma. Aditiva: a flag nasce falsa e o token
 * nulo; a versão publicada não as usa e continua funcionando.
 */
export class UsuarioMfaRecovery1794355200000 implements MigrationInterface {
  private readonly columns = [
    new TableColumn({
      name: 'mfa_reset_required',
      type: 'tinyint',
      isNullable: false,
      default: 0,
    }),
    new TableColumn({
      name: 'mfa_reset_token_hash',
      type: 'varchar',
      length: '64',
      isNullable: true,
    }),
    new TableColumn({
      name: 'mfa_reset_expires_at',
      type: 'datetime',
      isNullable: true,
    }),
  ];

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const column of this.columns) {
      if (!(await queryRunner.hasColumn('usuario', column.name)))
        await queryRunner.addColumn('usuario', column);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const column of this.columns) {
      if (await queryRunner.hasColumn('usuario', column.name))
        await queryRunner.dropColumn('usuario', column.name);
    }
  }
}
