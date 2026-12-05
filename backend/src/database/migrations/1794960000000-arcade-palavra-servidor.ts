import { MigrationInterface, QueryRunner } from 'typeorm';

const WITH_PALAVRA =
  "enum('quiz','phishing','data_classify','client_only','palavra')";
const WITHOUT_PALAVRA = "enum('quiz','phishing','data_classify','client_only')";

/**
 * Palavra Secreta conferida no servidor: novo tipo `palavra` no catálogo do arcade e o
 * cadastro existente (`termotech`, antes `client_only`) passa a usá-lo. Aditiva: o valor
 * antigo do enum continua aceito e nenhuma linha é apagada.
 */
export class ArcadePalavraServidor1794960000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('arcade_game'))) return;
    await queryRunner.query(
      `ALTER TABLE \`arcade_game\` MODIFY \`game_type\` ${WITH_PALAVRA} NOT NULL`,
    );
    await queryRunner.query(
      "UPDATE `arcade_game` SET `game_type` = 'palavra' WHERE `slug` = 'termotech' AND `game_type` = 'client_only'",
    );
  }

  /**
   * Antes de voltar o catálogo, encerra as partidas `palavra` ainda pendentes: o código
   * antigo não tem handler para esse tipo e, ao reencontrá-las (mesmo slug `termotech`),
   * ficaria logando erro. Ficam concluídas e vencidas, sem `submitted_at`: não entram
   * em painéis nem geram recompensa.
   */
  async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('arcade_run'))
      await queryRunner.query(
        "UPDATE `arcade_run` SET `completed` = 1, `expires_at` = LEAST(`expires_at`, NOW(6)) WHERE `game_type` = 'palavra' AND `completed` = 0",
      );
    if (!(await queryRunner.hasTable('arcade_game'))) return;
    await queryRunner.query(
      "UPDATE `arcade_game` SET `game_type` = 'client_only' WHERE `game_type` = 'palavra'",
    );
    await queryRunner.query(
      `ALTER TABLE \`arcade_game\` MODIFY \`game_type\` ${WITHOUT_PALAVRA} NOT NULL`,
    );
  }
}
