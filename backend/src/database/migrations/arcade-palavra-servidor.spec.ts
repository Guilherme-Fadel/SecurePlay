import { ArcadePalavraServidor1794960000000 } from './1794960000000-arcade-palavra-servidor';
import { ArcadeGameType } from '../../arcade/entities/arcade-game.entity';

describe('Migração da Palavra Secreta conferida no servidor', () => {
  it('acrescenta o tipo palavra sem remover os antigos e promove só o termotech local', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const hasTable = jest.fn().mockResolvedValue(true);
    await new ArcadePalavraServidor1794960000000().up({
      query,
      hasTable,
    } as never);
    const [alter, update] = query.mock.calls.map(([sql]) => sql as string);
    for (const type of Object.values(ArcadeGameType))
      expect(alter).toContain(`'${type}'`);
    expect(alter).toMatch(/^ALTER TABLE `arcade_game` MODIFY `game_type`/);
    expect(update).toContain("SET `game_type` = 'palavra'");
    expect(update).toContain("`slug` = 'termotech'");
    expect(update).toContain("`game_type` = 'client_only'");
  });

  it('rollback devolve o termotech para client_only antes de tirar o valor do enum', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const hasTable = jest.fn().mockResolvedValue(true);
    await new ArcadePalavraServidor1794960000000().down({
      query,
      hasTable,
    } as never);
    const [update, alter] = query.mock.calls.map(([sql]) => sql as string);
    expect(update).toContain("SET `game_type` = 'client_only'");
    expect(alter).not.toContain("'palavra'");
    expect(alter).toContain("'client_only'");
  });

  it('não faz nada sem a tabela do catálogo', async () => {
    const query = jest.fn();
    await new ArcadePalavraServidor1794960000000().up({
      query,
      hasTable: jest.fn().mockResolvedValue(false),
    } as never);
    expect(query).not.toHaveBeenCalled();
  });
});
