import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LGPD (minimização): aluno não tem telefone desde 5c84ad2, mas o que já estava gravado
 * continuava no banco. Apaga o telefone de toda conta de aluno (papel `user`) e dos
 * cadastros pendentes que vão virar aluno: teste gratuito e convite que não é de
 * professor ou administrador (a mesma regra do registro, que trata qualquer outro papel
 * de convite como aluno). Professores e administradores mantêm o telefone.
 */
export class LimparTelefoneDeAluno1794960000001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('usuario', 'phone'))
      await queryRunner.query(
        "UPDATE `usuario` SET `phone` = NULL WHERE `role` = 'user' AND `phone` IS NOT NULL",
      );
    if (await queryRunner.hasColumn('pending_registration', 'phone'))
      await queryRunner.query(
        "UPDATE `pending_registration` `p` LEFT JOIN `convite` `c` ON `c`.`id` = `p`.`invite_id` SET `p`.`phone` = NULL WHERE `p`.`phone` IS NOT NULL AND (`p`.`kind` <> 'invite' OR `c`.`id` IS NULL OR `c`.`role` NOT IN ('admin', 'teacher'))",
      );
  }

  /** Irreversível de propósito: o telefone apagado não volta (nem deveria voltar). */
  async down(): Promise<void> {}
}
