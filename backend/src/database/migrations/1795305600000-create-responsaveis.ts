import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * Comunicação com responsáveis (P8) e relatório do aluno para o responsável (R6).
 * Duas tabelas novas, fora do synchronize; nenhuma tabela existente muda.
 *
 * `responsavel_aluno`: e-mail do responsável cadastrado pela escola, no máximo dois
 * por aluno (regra no serviço) e nunca o mesmo e-mail duas vezes no mesmo aluno
 * (`ux_responsavel_aluno_email`). O responsável só recebe resumos depois de
 * confirmar pelo link (double opt-in). Os tokens ficam só como hash SHA-256:
 * - `confirmacao_token_hash`: uso único, validade em `confirmacao_expira_em` (7 dias);
 * - `descadastro_token_hash`: link de descadastro de todos os e-mails. O token é
 *   derivado de `descadastro_chave` com uma chave do servidor (HMAC), então a linha
 *   do banco sozinha não basta para descadastrar ninguém.
 * `confirmacao_enviada_em` nulo com status pendente = confirmação na fila (limite
 * diário de e-mails). `ultimo_resumo_semana` (segunda da semana resumida) deixa o
 * resumo semanal idempotente.
 *
 * `responsavel_relatorio_link`: links do relatório (só leitura) com token aleatório
 * guardado como hash, por aluno e responsável; `responsavel_id` nulo = prévia gerada
 * pela gestão. Conta excluída leva tudo (ON DELETE CASCADE); a anonimização da LGPD
 * apaga as duas tabelas do aluno (LgpdService).
 */
const RESPONSAVEL = new Table({
  name: 'responsavel_aluno',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'aluno_id', type: 'int' },
    { name: 'empresa_id', type: 'int' },
    { name: 'email', type: 'varchar', length: '254' },
    {
      name: 'status',
      type: 'enum',
      enum: ['pendente', 'confirmado', 'descadastrado'],
      default: "'pendente'",
    },
    {
      name: 'confirmacao_token_hash',
      type: 'char',
      length: '64',
      isNullable: true,
    },
    { name: 'confirmacao_expira_em', type: 'datetime', isNullable: true },
    { name: 'confirmacao_enviada_em', type: 'datetime', isNullable: true },
    { name: 'confirmado_em', type: 'datetime', isNullable: true },
    { name: 'descadastro_chave', type: 'char', length: '43' },
    { name: 'descadastro_token_hash', type: 'char', length: '64' },
    { name: 'descadastrado_em', type: 'datetime', isNullable: true },
    { name: 'ultimo_resumo_semana', type: 'date', isNullable: true },
    { name: 'ultimo_resumo_em', type: 'datetime', isNullable: true },
    { name: 'criado_por', type: 'int', isNullable: true },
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
      name: 'ux_responsavel_aluno_email',
      columnNames: ['aluno_id', 'email'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ux_responsavel_confirmacao_token',
      columnNames: ['confirmacao_token_hash'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ux_responsavel_descadastro_token',
      columnNames: ['descadastro_token_hash'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ix_responsavel_status_resumo',
      columnNames: ['status', 'ultimo_resumo_semana'],
    }),
    new TableIndex({
      name: 'ix_responsavel_status_envio',
      columnNames: ['status', 'confirmacao_enviada_em'],
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_responsavel_aluno_usuario',
      columnNames: ['aluno_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_responsavel_aluno_autor',
      columnNames: ['criado_por'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
  ],
});

const RELATORIO_LINK = new Table({
  name: 'responsavel_relatorio_link',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'aluno_id', type: 'int' },
    { name: 'responsavel_id', type: 'int', isNullable: true },
    { name: 'token_hash', type: 'char', length: '64' },
    {
      name: 'origem',
      type: 'enum',
      enum: ['resumo', 'gestao'],
    },
    { name: 'criado_por', type: 'int', isNullable: true },
    { name: 'expira_em', type: 'datetime' },
    {
      name: 'created_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
    },
  ],
  indices: [
    new TableIndex({
      name: 'ux_responsavel_relatorio_token',
      columnNames: ['token_hash'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ix_responsavel_relatorio_expira',
      columnNames: ['expira_em'],
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_responsavel_relatorio_aluno',
      columnNames: ['aluno_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_responsavel_relatorio_responsavel',
      columnNames: ['responsavel_id'],
      referencedTableName: 'responsavel_aluno',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_responsavel_relatorio_autor',
      columnNames: ['criado_por'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
  ],
});

export class CreateResponsaveis1795305600000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasTable(RESPONSAVEL.name)))
      await runner.createTable(RESPONSAVEL);
    if (!(await runner.hasTable(RELATORIO_LINK.name)))
      await runner.createTable(RELATORIO_LINK);
  }

  /** Apaga os responsáveis cadastrados e os links: perda irreversível, somente após backup. */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(RELATORIO_LINK.name))
      await runner.dropTable(RELATORIO_LINK.name);
    if (await runner.hasTable(RESPONSAVEL.name))
      await runner.dropTable(RESPONSAVEL.name);
  }
}
