import type { DynamicModule } from '@nestjs/common';
import type * as SentrySdk from '@sentry/nestjs';
import {
  sampleRate,
  scrubBreadcrumb,
  scrubEvent,
  scrubSpan,
} from './sentry-scrub';

/**
 * Fachada do Sentry. O SDK só é carregado (require) quando SENTRY_DSN existe: só
 * carregar o pacote custa ~50 MB de RSS, caro demais no plano Free do Render para
 * quem não usa. Sem DSN, todas as funções daqui são no-op.
 */
let sdk: typeof SentrySdk | undefined;

export function sentryOptions(
  env: NodeJS.ProcessEnv = process.env,
): SentrySdk.NodeOptions | null {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) return null;
  return {
    dsn,
    environment:
      env.SENTRY_ENVIRONMENT?.trim() || env.NODE_ENV || 'development',
    // O Render expõe o commit do deploy; serve para ligar o erro à versão.
    release: env.SENTRY_RELEASE?.trim() || env.RENDER_GIT_COMMIT || undefined,
    tracesSampleRate: sampleRate(env.SENTRY_TRACES_SAMPLE_RATE, 0),
    // SDK v11: dataCollection substitui sendDefaultPii (removido). Tudo desligado;
    // o que ainda chega ao Sentry passa por scrubEvent/scrubSpan/scrubBreadcrumb.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
      queues: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
    },
    beforeSend: (event, hint) => scrubEvent(event, hint),
    // Sem beforeSendTransaction: no v11 o padrão é span streaming, que ignora essa
    // opção (deprecated, sai na v12) e avisa no console. Transações viram spans aqui.
    beforeSendSpan: (span) => scrubSpan(span),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
  };
}

/** Chamado por instrument.ts antes de qualquer outro módulo. */
export function initSentry(env: NodeJS.ProcessEnv = process.env): boolean {
  const options = sentryOptions(env);
  if (!options) return false;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  sdk = require('@sentry/nestjs') as typeof SentrySdk;
  sdk.init(options);
  return true;
}

export function sentryEnabled(): boolean {
  return sdk !== undefined;
}

/** SentryModule nomeia as transações pela rota; só entra com o SDK ligado. */
export function sentryModules(): DynamicModule[] {
  if (!sdk) return [];
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const setup = require('@sentry/nestjs/setup') as {
    SentryModule: { forRoot(): DynamicModule };
  };
  return [setup.SentryModule.forRoot()];
}

/** Erro 5xx/não tratado: só com id da requisição e id do usuário. */
export function reportException(
  exception: unknown,
  contexto: { requestId?: string; userId?: string },
): void {
  if (!sdk) return;
  const sentry = sdk;
  sentry.withScope((scope) => {
    if (contexto.requestId) scope.setTag('request_id', contexto.requestId);
    if (contexto.userId) scope.setUser({ id: contexto.userId });
    sentry.captureException(exception, {
      mechanism: { handled: false, type: 'auto.http.secureplay.filter' },
    });
  });
}
