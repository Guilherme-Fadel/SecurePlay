import { QueryFailedError } from 'typeorm';
import { ActivityCompletionService } from './activity-completion.service';
import { isDuplicateKeyError } from './duplicate-key';
import * as credit from './credit-season-xp';

jest.mock('./credit-season-xp', () => ({
  withSeasonXpTransaction: jest.fn(),
  creditSeasonXpInTransaction: jest.fn(),
}));

function duplicateError() {
  return new QueryFailedError('INSERT ...', [], {
    code: 'ER_DUP_ENTRY',
    errno: 1062,
    message: 'Duplicate entry',
  } as unknown as Error);
}

describe('ActivityCompletionService: envio duplicado', () => {
  const stored = {
    id: 'c1',
    result: { score: 100, pointsEarned: 50 },
    effects_processed: true,
  };
  let findOne: jest.Mock;
  let service: ActivityCompletionService;

  beforeEach(() => {
    findOne = jest.fn();
    const source = {
      getRepository: () => ({ findOne, findOneBy: jest.fn(() => stored) }),
    };
    const redis = { acquireLease: jest.fn().mockResolvedValue(false) };
    service = new ActivityCompletionService(
      source as never,
      redis as never,
      { emitAsync: jest.fn(), emit: jest.fn() } as never,
    );
  });

  it('reconhece ER_DUP_ENTRY embrulhado ou não', () => {
    expect(isDuplicateKeyError(duplicateError())).toBe(true);
    expect(isDuplicateKeyError({ errno: 1062 })).toBe(true);
    expect(isDuplicateKeyError(new Error('outro'))).toBe(false);
    expect(isDuplicateKeyError(null)).toBe(false);
  });

  it('devolve o resultado já gravado quando o concorrente venceu a chave única', async () => {
    (credit.withSeasonXpTransaction as jest.Mock).mockRejectedValue(
      duplicateError(),
    );
    findOne.mockResolvedValue(stored);
    const action = jest.fn();

    await expect(service.complete(7, 'challenge', 2, action)).resolves.toEqual(
      stored.result,
    );
    expect(action).not.toHaveBeenCalled();
  });

  it('repassa a duplicidade se nada foi gravado para a atividade', async () => {
    const error = duplicateError();
    (credit.withSeasonXpTransaction as jest.Mock).mockRejectedValue(error);
    findOne.mockResolvedValue(null);

    await expect(service.complete(7, 'challenge', 2, jest.fn())).rejects.toBe(
      error,
    );
  });

  it('não engole outros erros', async () => {
    const error = new Error('falha de rede');
    (credit.withSeasonXpTransaction as jest.Mock).mockRejectedValue(error);

    await expect(service.complete(7, 'challenge', 2, jest.fn())).rejects.toBe(
      error,
    );
    expect(findOne).not.toHaveBeenCalled();
  });

  it('lê a conclusão existente com trava dentro da transação', async () => {
    let repoFindOne: jest.Mock | undefined;
    (credit.withSeasonXpTransaction as jest.Mock).mockImplementation(
      (
        _repo: unknown,
        _id: number,
        fn: (m: unknown, s: string, d: Date) => Promise<unknown>,
      ) => {
        const repo = { findOne: jest.fn().mockResolvedValue(stored) };
        repoFindOne = repo.findOne;
        return fn({ getRepository: () => repo }, '2026-12', new Date());
      },
    );

    await expect(
      service.complete(7, 'challenge', 2, jest.fn()),
    ).resolves.toEqual(stored.result);
    expect(repoFindOne).toHaveBeenCalledWith(
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
  });
});
