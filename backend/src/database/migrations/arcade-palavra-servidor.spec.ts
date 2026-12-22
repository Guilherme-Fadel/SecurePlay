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

  it('rollback encerra partidas palavra pendentes e devolve o termotech para client_only antes de tirar o valor do enum', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const hasTable = jest.fn().mockResolvedValue(true);
    await new ArcadePalavraServidor1794960000000().down({
      query,
      hasTable,
    } as never);
    const [encerra, update, alter] = query.mock.calls.map(
      ([sql]) => sql as string,
    );
    expect(encerra).toMatch(/^UPDATE `arcade_run` SET `completed` = 1/);
    expect(encerra).toContain('`expires_at` = LEAST(`expires_at`, NOW(6))');
    expect(encerra).toContain(
      "WHERE `game_type` = 'palavra' AND `completed` = 0",
    );
    expect(encerra).not.toContain('submitted_at');
    expect(update).toContain("SET `game_type` = 'client_only'");
    expect(alter).not.toContain("'palavra'");
    expect(alter).toContain("'client_only'");
  });

  it('rollback sem arcade_run só volta o catálogo', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const hasTable = jest.fn((nome: string) =>
      Promise.resolve(nome === 'arcade_game'),
    );
    await new ArcadePalavraServidor1794960000000().down({
      query,
      hasTable,
    } as never);
    expect(query).toHaveBeenCalledTimes(2);
    const [primeira] = query.mock.calls[0] as [string];
    expect(primeira).toContain('UPDATE `arcade_game`');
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
