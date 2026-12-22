import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * Relatórios agendados por e-mail (R7): resumo semanal das turmas para o
 * professor e relatório mensal da escola para a direção. Uma tabela nova, fora
 * do synchronize; nenhuma tabela existente muda.
 *
 * `relatorio_email_preferencia`: uma linha por pessoa e tipo de relatório, criada
 * no primeiro envio ou quando a própria pessoa mexe no interruptor. Sem linha =
 * recebe (ligado por padrão). `ativo = 0` = a pessoa desligou (no console ou pelo
 * link do e-mail). O descadastro sem login usa um token derivado de
 * `descadastro_chave` com uma chave do servidor (HMAC): o banco guarda só o hash
 * SHA-256, então a linha sozinha não basta para descadastrar ninguém.
 * `ultimo_periodo` (segunda `YYYY-MM-DD` da semana ou `YYYY-MM` do mês) deixa o
 * envio idempotente: a marca é gravada por atualização condicional antes do envio
 * e desfeita se o envio falhar. Conta excluída leva as linhas (ON DELETE CASCADE).
 */
const PREFERENCIA = new Table({
  name: 'relatorio_email_preferencia',
  columns: [
    { name: 'usuario_id', type: 'int', isPrimary: true },
    {
      name: 'tipo',
      type: 'enum',
      enum: ['semanal_professor', 'mensal_escola'],
      isPrimary: true,
    },
    { name: 'ativo', type: 'tinyint', width: 1, default: 1 },
    { name: 'descadastro_chave', type: 'char', length: '43' },
    { name: 'descadastro_token_hash', type: 'char', length: '64' },
    { name: 'desligado_em', type: 'datetime', isNullable: true },
    { name: 'ultimo_periodo', type: 'varchar', length: '10', isNullable: true },
    { name: 'ultimo_envio_em', type: 'datetime', isNullable: true },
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
      name: 'ux_relatorio_email_descadastro',
      columnNames: ['descadastro_token_hash'],
      isUnique: true,
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_relatorio_email_usuario',
      columnNames: ['usuario_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
});

export class RelatorioEmail1795478400000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasTable(PREFERENCIA.name)))
      await runner.createTable(PREFERENCIA);
  }

  /** Apaga as preferências (quem desligou volta a receber): só após backup. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(PREFERENCIA.name))
      await runner.dropTable(PREFERENCIA.name);
  }
}
