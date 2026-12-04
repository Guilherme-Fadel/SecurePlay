import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Último acesso das contas para a gestão: `last_login_at` (sessão emitida no
 * login ou na confirmação do MFA) e `last_seen_at` (última requisição
 * autenticada, gravada no máximo a cada 5 minutos). Nulas = sem registro.
 */
export class UsuarioUltimoAcesso1794441600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    for (const name of ['last_login_at', 'last_seen_at']) {
      if (await queryRunner.hasColumn('usuario', name)) continue;
      await queryRunner.addColumn(
        'usuario',
        new TableColumn({
          name,
          type: 'datetime',
          precision: 6,
          isNullable: true,
          default: null,
        }),
      );
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const name of ['last_seen_at', 'last_login_at']) {
      if (await queryRunner.hasColumn('usuario', name))
        await queryRunner.dropColumn('usuario', name);
    }
  }
}
