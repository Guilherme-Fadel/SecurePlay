import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Papéis mais finos (A7): `coordinator` (coordenação pedagógica da escola) e
 * `support` (suporte da plataforma, só leitura).
 *
 * `usuario.role` é varchar(20) e `convite.role` é varchar(32), sem ENUM nem
 * CHECK: os papéis novos cabem sem mudar o esquema, então o `up` não altera
 * nada. A migração existe para o `down`: o código anterior não conhece os papéis
 * novos (a sessão de quem os tem é recusada e um convite pendente de
 * coordenação ou suporte viraria cadastro de aluno). Por isso o `down` recusa
 * enquanto houver conta ou convite em aberto com esses papéis; antes de voltar
 * a versão, troque o papel dessas contas (coordenação para professor ou
 * administrador; suporte inativado) e revogue os convites.
 */
export class PapeisCoordenacaoSuporte1795824000000 implements MigrationInterface {
  async up(): Promise<void> {}

  async down(queryRunner: QueryRunner): Promise<void> {
    const [usuarios] = (await queryRunner.query(
      "SELECT COUNT(*) AS total FROM `usuario` WHERE `role` IN ('coordinator', 'support')",
    )) as { total: number | string }[];
    const [convites] = (await queryRunner.query(
      "SELECT COUNT(*) AS total FROM `convite` WHERE `role` IN ('coordinator', 'support') AND `revoked` = 0 AND `uses` < `max_uses` AND `expires_at` > NOW()",
    )) as { total: number | string }[];
    const contas = Number(usuarios?.total ?? 0);
    const abertos = Number(convites?.total ?? 0);
    if (contas > 0 || abertos > 0)
      throw new Error(
        `Reversão recusada: ${contas} conta(s) e ${abertos} convite(s) em aberto com papel de coordenação ou suporte. ` +
          'Troque o papel dessas contas (ou inative o suporte) e revogue os convites antes de reverter.',
      );
  }
}
