import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * LGPD: aceite versionado dos termos, consentimento do responsável (menores de 13)
 * e marca de anonimização da conta. Só colunas novas e nulas/default: não altera dados.
 */
export class LgpdUsuario1794787200000 implements MigrationInterface {
  private colunas(): TableColumn[] {
    return [
      new TableColumn({
        name: 'termos_versao',
        type: 'varchar',
        length: '20',
        isNullable: true,
      }),
      new TableColumn({
        name: 'termos_aceitos_em',
        type: 'datetime',
        precision: 6,
        isNullable: true,
      }),
      new TableColumn({
        name: 'consentimento_status',
        type: 'varchar',
        length: '16',
        default: "'nao_exigido'",
      }),
      new TableColumn({
        name: 'consentimento_origem',
        type: 'varchar',
        length: '24',
        isNullable: true,
      }),
      new TableColumn({
        name: 'consentimento_registrado_em',
        type: 'datetime',
        precision: 6,
        isNullable: true,
      }),
      new TableColumn({
        name: 'consentimento_registrado_por',
        type: 'int',
        isNullable: true,
      }),
      new TableColumn({
        name: 'consentimento_observacao',
        type: 'varchar',
        length: '255',
        isNullable: true,
      }),
      new TableColumn({
        name: 'criado_em',
        type: 'datetime',
        precision: 6,
        default: 'CURRENT_TIMESTAMP(6)',
      }),
      new TableColumn({
        name: 'anonimizado_em',
        type: 'datetime',
        precision: 6,
        isNullable: true,
      }),
    ];
  }

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const coluna of this.colunas()) {
      if (await queryRunner.hasColumn('usuario', coluna.name)) continue;
      await queryRunner.addColumn('usuario', coluna);
    }
    // Alunos já existentes: quem tem menos de 13 anos (ou não informou nascimento) fica
    // com o consentimento pendente até a escola registrar; adultos seguem "não exigido".
    await queryRunner.query(
      "UPDATE usuario SET consentimento_status = 'pendente' " +
        "WHERE role = 'user' AND consentimento_status = 'nao_exigido' " +
        'AND (birth_date IS NULL OR birth_date > DATE_SUB(CURDATE(), INTERVAL 13 YEAR))',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const coluna of [...this.colunas()].reverse()) {
      if (await queryRunner.hasColumn('usuario', coluna.name))
        await queryRunner.dropColumn('usuario', coluna.name);
    }
  }
}
