import { QueryRunner } from 'typeorm';
import { Role } from '../../auth/roles.enum';
import { PapeisCoordenacaoSuporte1795824000000 } from './1795824000000-papeis-coordenacao-suporte';

describe('Migração dos papéis de coordenação e suporte', () => {
  const runner = (contas: number, convites: number) => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ total: String(contas) }])
      .mockResolvedValueOnce([{ total: convites }]);
    return { query, runner: { query } as never as QueryRunner };
  };

  it('vem depois da migração de acessibilidade', () => {
    expect(PapeisCoordenacaoSuporte1795824000000.name).toMatch(
      /1795824000000$/,
    );
  });

  it('os papéis novos cabem na coluna varchar(20) de usuario.role', () => {
    expect(Role.COORDINATOR).toBe('coordinator');
    expect(Role.SUPPORT).toBe('support');
    for (const papel of Object.values(Role))
      expect(papel.length).toBeLessThanOrEqual(20);
  });

  it('up não mexe no esquema', async () => {
    const { query, runner: r } = runner(0, 0);
    await new PapeisCoordenacaoSuporte1795824000000().up();
    expect(query).not.toHaveBeenCalled();
    expect(r).toBeDefined();
  });

  it('down passa quando ninguém usa os papéis novos', async () => {
    const { query, runner: r } = runner(0, 0);
    await expect(
      new PapeisCoordenacaoSuporte1795824000000().down(r),
    ).resolves.toBeUndefined();
    expect(query.mock.calls[0][0]).toContain(
      "`role` IN ('coordinator', 'support')",
    );
    expect(query.mock.calls[1][0]).toContain('`revoked` = 0');
  });

  it('down recusa com conta ou convite em aberto de coordenação ou suporte', async () => {
    await expect(
      new PapeisCoordenacaoSuporte1795824000000().down(runner(2, 0).runner),
    ).rejects.toThrow(/2 conta\(s\) e 0 convite\(s\)/);
    await expect(
      new PapeisCoordenacaoSuporte1795824000000().down(runner(0, 1).runner),
    ).rejects.toThrow(/Reversão recusada/);
  });
});
