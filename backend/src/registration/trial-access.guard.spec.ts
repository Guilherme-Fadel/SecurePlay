import { TrialAccessGuard } from './trial-access.guard';

describe('Fim do teste gratuito', () => {
  it('bloqueia uma chamada autenticada após o prazo mesmo com JWT válido', async () => {
    const guard = new TrialAccessGuard(
      { getAllAndOverride: jest.fn().mockReturnValue(false) } as never,
      {
        getRepository: () => ({
          findOne: jest
            .fn()
            .mockResolvedValue({ trial_ends_at: new Date(Date.now() - 1000) }),
        }),
      } as never,
    );
    const context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => ({ user: { userId: 7 } }) }),
    };
    await expect(guard.canActivate(context as never)).rejects.toThrow(
      'Seu teste gratuito terminou',
    );
  });

  it('usa o prazo já carregado com a sessão, sem consultar o banco', async () => {
    const getRepository = jest.fn();
    const guard = new TrialAccessGuard(
      { getAllAndOverride: jest.fn().mockReturnValue(false) } as never,
      { getRepository } as never,
    );
    const com = (trialEndsAt: Date | null) =>
      guard.canActivate({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({ user: { userId: 7, trialEndsAt } }),
        }),
      } as never);
    await expect(com(null)).resolves.toBe(true);
    await expect(com(new Date(Date.now() + 60_000))).resolves.toBe(true);
    await expect(com(new Date(Date.now() - 1000))).rejects.toThrow(
      'Seu teste gratuito terminou',
    );
    expect(getRepository).not.toHaveBeenCalled();
  });
});
