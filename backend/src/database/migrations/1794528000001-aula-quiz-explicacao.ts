import {
  MigrationInterface,
  QueryRunner,
  TableColumn,
  TableIndex,
} from 'typeorm';

const INDICE_CHAVE = new TableIndex({
  name: 'ux_aula_quiz_aula_chave',
  columnNames: ['aula_id', 'chave'],
  isUnique: true,
});

/**
 * Quiz das aulas em blocos (ADR 0004): `explicacao` aparece para o aluno depois da
 * correção e `chave` liga a pergunta do documento à linha publicada, para que editar
 * o texto não troque o id da pergunta. Nulas nas perguntas antigas.
 */
export class AulaQuizExplicacao1794528000001 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasColumn('aula_quiz', 'explicacao'))) {
      await runner.addColumn(
        'aula_quiz',
        new TableColumn({
          name: 'explicacao',
          type: 'varchar',
          length: '500',
          isNullable: true,
        }),
      );
    }
    if (!(await runner.hasColumn('aula_quiz', 'chave'))) {
      await runner.addColumn(
        'aula_quiz',
        new TableColumn({
          name: 'chave',
          type: 'varchar',
          length: '32',
          isNullable: true,
        }),
      );
      await runner.createIndex('aula_quiz', INDICE_CHAVE);
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasColumn('aula_quiz', 'chave')) {
      await runner.dropIndex('aula_quiz', INDICE_CHAVE.name!);
      await runner.dropColumn('aula_quiz', 'chave');
    }
    if (await runner.hasColumn('aula_quiz', 'explicacao')) {
      await runner.dropColumn('aula_quiz', 'explicacao');
    }
  }
}
