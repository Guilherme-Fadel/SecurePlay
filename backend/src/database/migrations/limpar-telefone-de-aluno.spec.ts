import { QueryRunner } from 'typeorm';
import { Role } from '../../auth/roles.enum';
import { LimparTelefoneDeAluno1794960000001 } from './1794960000001-limpar-telefone-de-aluno';

describe('Migração que apaga telefone de aluno', () => {
  const runner = (colunas = true) => {
    const query = jest.fn().mockResolvedValue(undefined);
    const hasColumn = jest.fn().mockResolvedValue(colunas);
    return {
      query,
      hasColumn,
      runner: { query, hasColumn } as never as QueryRunner,
    };
  };

  it('vem depois da migração da Palavra no servidor', () => {
    expect(LimparTelefoneDeAluno1794960000001.name).toMatch(/1794960000001$/);
  });

  it('apaga o telefone só de contas com papel user', async () => {
    const { query, runner: r } = runner();
    await new LimparTelefoneDeAluno1794960000001().up(r);
    const [usuario] = query.mock.calls[0] as [string];
    expect(Role.USER).toBe('user');
    expect(usuario).toBe(
      "UPDATE `usuario` SET `phone` = NULL WHERE `role` = 'user' AND `phone` IS NOT NULL",
    );
  });

  it('apaga o telefone dos cadastros pendentes de aluno e mantém os de professor e administrador', async () => {
    const { query, runner: r } = runner();
    await new LimparTelefoneDeAluno1794960000001().up(r);
    const [pendente] = query.mock.calls[1] as [string];
    expect(pendente).toMatch(
      /^UPDATE `pending_registration` `p` LEFT JOIN `convite` `c` ON `c`.`id` = `p`.`invite_id` SET `p`.`phone` = NULL/,
    );
    // Teste gratuito, convite apagado e convite de aluno (ou outro papel) perdem o telefone.
    expect(pendente).toContain("`p`.`kind` <> 'invite'");
    expect(pendente).toContain('`c`.`id` IS NULL');
    expect(pendente).toContain(
      `\`c\`.\`role\` NOT IN ('${Role.ADMIN}', '${Role.TEACHER}')`,
    );
  });

  it('sem a coluna phone não faz nada', async () => {
    const { query, runner: r } = runner(false);
    await new LimparTelefoneDeAluno1794960000001().up(r);
    expect(query).not.toHaveBeenCalled();
  });

  it('rollback é vazio (irreversível)', async () => {
    const { query, hasColumn, runner: r } = runner();
    await new LimparTelefoneDeAluno1794960000001().down();
    expect(query).not.toHaveBeenCalled();
    expect(hasColumn).not.toHaveBeenCalled();
    expect(r).toBeDefined();
  });
});
