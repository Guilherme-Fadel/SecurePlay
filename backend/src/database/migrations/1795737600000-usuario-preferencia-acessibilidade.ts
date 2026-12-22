import { MigrationInterface, QueryRunner, Table } from 'typeorm';

/**
 * Acessibilidade e modo leitura (P10): preferências da própria conta, uma linha
 * por pessoa. Tabela nova, fora do synchronize; nenhuma tabela existente muda.
 *
 * Sem linha = tudo no padrão (texto normal, sem alto contraste, animações do
 * aparelho, fonte da marca, sem botões de ouvir). `texto` vai de 0 (normal) a 2
 * (muito grande). `menos_animacoes = 0` ainda respeita o `prefers-reduced-motion`
 * do aparelho: a coluna só liga a redução, nunca a desliga. Conta excluída leva a
 * linha (ON DELETE CASCADE); a anonimização da LGPD apaga a linha explicitamente.
 */
const PREFERENCIA = new Table({
  name: 'usuario_preferencia_acessibilidade',
  columns: [
    { name: 'usuario_id', type: 'int', isPrimary: true },
    { name: 'texto', type: 'tinyint', unsigned: true, default: 0 },
    { name: 'alto_contraste', type: 'tinyint', width: 1, default: 0 },
    { name: 'menos_animacoes', type: 'tinyint', width: 1, default: 0 },
    { name: 'fonte_leitura', type: 'tinyint', width: 1, default: 0 },
    { name: 'leitura_voz', type: 'tinyint', width: 1, default: 0 },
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
  foreignKeys: [
    {
      name: 'fk_usuario_preferencia_acessibilidade_usuario',
      columnNames: ['usuario_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
  ],
});

export class UsuarioPreferenciaAcessibilidade1795737600000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasTable(PREFERENCIA.name)))
      await runner.createTable(PREFERENCIA);
  }

  /** Apaga as preferências (todos voltam ao padrão): só após backup. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(PREFERENCIA.name))
      await runner.dropTable(PREFERENCIA.name);
  }
}
