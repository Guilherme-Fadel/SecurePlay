const mockCarregado = jest.fn();
const mockScope = { setTag: jest.fn(), setUser: jest.fn() };
const mockSdk = {
  init: jest.fn(),
  captureException: jest.fn(),
  withScope: jest.fn((fn: (scope: typeof mockScope) => void) => fn(mockScope)),
};
jest.mock('@sentry/nestjs', () => {
  mockCarregado();
  return mockSdk;
});

import {
  initSentry,
  reportException,
  sentryEnabled,
  sentryOptions,
} from './sentry';

describe('fachada do Sentry', () => {
  it('sem SENTRY_DSN não carrega o SDK e não reporta nada', () => {
    expect(sentryOptions({})).toBeNull();
    expect(sentryOptions({ SENTRY_DSN: '  ' })).toBeNull();
    expect(initSentry({})).toBe(false);
    reportException(new Error('x'), { requestId: 'r' });
    expect(sentryEnabled()).toBe(false);
    expect(mockCarregado).not.toHaveBeenCalled();
    expect(mockSdk.captureException).not.toHaveBeenCalled();
  });

  it('opções desligam toda coleta automática e usam amostragem baixa', () => {
    const options = sentryOptions({
      SENTRY_DSN: 'https://k@o1.ingest.us.sentry.io/1',
      NODE_ENV: 'production',
      RENDER_GIT_COMMIT: 'abc123',
    });
    expect(options).toMatchObject({
      environment: 'production',
      release: 'abc123',
      tracesSampleRate: 0,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        databaseQueryData: false,
        stackFrameVariables: false,
      },
    });
    expect(options).not.toHaveProperty('sendDefaultPii', true);
    // SDK v11 usa span streaming: beforeSendTransaction é ignorado (deprecated);
    // transações saem como spans e passam por beforeSendSpan.
    expect(options).not.toHaveProperty('beforeSendTransaction');
    expect(options?.beforeSendSpan).toEqual(expect.any(Function));
    expect(
      sentryOptions({
        SENTRY_DSN: 'https://k@o1.ingest.us.sentry.io/1',
        SENTRY_TRACES_SAMPLE_RATE: '0.05',
      })?.tracesSampleRate,
    ).toBe(0.05);
  });

  it('com SENTRY_DSN inicia e reporta só com requestId e id do usuário', () => {
    expect(
      initSentry({ SENTRY_DSN: 'https://k@o1.ingest.us.sentry.io/1' }),
    ).toBe(true);
    expect(mockCarregado).toHaveBeenCalledTimes(1);
    expect(mockSdk.init).toHaveBeenCalledTimes(1);

    const erro = new Error('falha');
    reportException(erro, { requestId: 'req-1', userId: '7' });
    expect(mockScope.setTag).toHaveBeenCalledWith('request_id', 'req-1');
    expect(mockScope.setUser).toHaveBeenCalledWith({ id: '7' });
    expect(mockSdk.captureException).toHaveBeenCalledWith(
      erro,
      expect.objectContaining({ mechanism: expect.anything() as unknown }),
    );
  });
});
