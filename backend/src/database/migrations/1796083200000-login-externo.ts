import { MigrationInterface, QueryRunner, Table, TableColumn } from 'typeorm';

/**
 * Login pela escola (A8, fase 1: Google Workspace).
 *
 * - `usuario_login_externo`: vínculo de uma conta SecurePlay com a identidade do
 *   provedor (`sub` do ID token). Um `sub` por provedor (único) e uma conta só tem
 *   um vínculo por provedor. Guarda o e-mail do momento do vínculo (só para
 *   mostrar na conta e na auditoria); depois do vínculo o login é pelo `sub`.
 *   Nenhum token do provedor é guardado. Conta excluída leva a linha (CASCADE);
 *   a anonimização da LGPD apaga a linha explicitamente.
 * - `empresa.dominios_google`: lista JSON de domínios do Google Workspace aceitos
 *   pela escola. Nulo ou vazio = login com Google desligado para a escola.
 */
const VINCULO = new Table({
  name: 'usuario_login_externo',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'usuario_id', type: 'int' },
    { name: 'provedor', type: 'varchar', length: '20' },
    { name: 'sub', type: 'varchar', length: '255' },
    { name: 'email', type: 'varchar', length: '255', isNullable: true },
    {
      name: 'criado_em',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
    },
    {
      name: 'ultimo_uso_em',
      type: 'datetime',
      precision: 6,
      isNullable: true,
    },
  ],
  uniques: [
    {
      name: 'ux_usuario_login_externo_provedor_sub',
      columnNames: ['provedor', 'sub'],
    },
    {
      name: 'ux_usuario_login_externo_usuario_provedor',
      columnNames: ['usuario_id', 'provedor'],
    },
  ],
  foreignKeys: [
    {
      name: 'fk_usuario_login_externo_usuario',
      columnNames: ['usuario_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
});

export class LoginExterno1796083200000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasTable(VINCULO.name)))
      await runner.createTable(VINCULO);
    if (!(await runner.hasColumn('empresa', 'dominios_google')))
      await runner.addColumn(
        'empresa',
        new TableColumn({
          name: 'dominios_google',
          type: 'json',
          isNullable: true,
        }),
      );
  }

  /** Desliga o login com Google em todas as escolas e apaga os vínculos: só após backup. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasColumn('empresa', 'dominios_google'))
      await runner.dropColumn('empresa', 'dominios_google');
    if (await runner.hasTable(VINCULO.name))
      await runner.dropTable(VINCULO.name);
  }
}
