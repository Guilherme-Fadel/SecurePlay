import { sessionTokenHash } from './session';
import { SessoesRevogadasService } from './sessoes-revogadas.service';

describe('SessoesRevogadasService', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    delete process.env.AUTH_REVOCATION_CACHE_TTL_MS;
  });
  const montar = (mget = jest.fn().mockResolvedValue([null, null])) => ({
    mget,
    sessoes: new SessoesRevogadasService({ mget } as never),
  });

  it('pergunta ao Redis uma vez a cada 30 s por sessão', async () => {
    const { sessoes, mget } = montar();
    expect(await sessoes.revogada('t')).toBe(false);
    jest.advanceTimersByTime(29_000);
    expect(await sessoes.revogada('t')).toBe(false);
    expect(mget).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(2_000);
    mget.mockResolvedValue(['1', null]); // encerrada por outro processo
    expect(await sessoes.revogada('t')).toBe(true);
  });

  it('logout neste processo vale na hora', async () => {
    const { sessoes } = montar();
    await sessoes.revogada('t');
    sessoes.aoRevogar({ tokenHash: sessionTokenHash('t') });
    expect(await sessoes.revogada('t')).toBe(true);
    expect(await sessoes.revogada('outro')).toBe(false);
  });

  it('logout durante a consulta ao Redis não é perdido', async () => {
    let responder!: (valor: null[]) => void;
    const { sessoes } = montar(
      jest.fn(() => new Promise<null[]>((resolve) => (responder = resolve))),
    );
    const consulta = sessoes.revogada('t');
    sessoes.aoRevogar({ tokenHash: sessionTokenHash('t') });
    responder([null, null]);
    expect(await consulta).toBe(true);
  });

  it('chave antiga do Redis e cache desligado', async () => {
    const { sessoes, mget } = montar(jest.fn().mockResolvedValue([null, '1']));
    expect(await sessoes.revogada('t')).toBe(true);
    process.env.AUTH_REVOCATION_CACHE_TTL_MS = '0';
    mget.mockResolvedValue([null, null]);
    await sessoes.revogada('t');
    await sessoes.revogada('t');
    expect(mget).toHaveBeenCalledTimes(3);
  });
});
