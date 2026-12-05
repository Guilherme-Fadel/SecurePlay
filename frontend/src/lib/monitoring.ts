import * as Sentry from '@sentry/react';
import { sampleRate, scrubBreadcrumb, scrubEvent, scrubSpan } from '@/lib/sentryScrub';

/**
 * Alertas de erro do frontend. Só é carregado (import dinâmico em main.tsx) quando
 * VITE_SENTRY_DSN existe no build; sem ele o SDK nem entra no bundle inicial.
 * Sem session replay. A coleta automática fica toda desligada e o que sobra passa
 * por sentryScrub (rota sem query, sem e-mails/números/textos entre aspas, sem
 * breadcrumbs de console ou de cliques). Erros 4xx e de rede do axios são descartados.
 */
export function initMonitoring(dsn: string): void {
  const tracesSampleRate = sampleRate(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE as string | undefined, 0);
  Sentry.init({
    dsn,
    environment: (import.meta.env.VITE_SENTRY_ENVIRONMENT as string | undefined)?.trim() || import.meta.env.MODE,
    // A Cloudflare Pages expõe o commit do build em CF_PAGES_COMMIT_SHA (ver vite.config.ts).
    release: (import.meta.env.VITE_SENTRY_RELEASE as string | undefined)?.trim() || undefined,
    tracesSampleRate,
    integrations: (padrao) => [
      ...padrao,
      ...(tracesSampleRate > 0 ? [Sentry.browserTracingIntegration()] : []),
    ],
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
    // opção (deprecated, sai na v12). Transações viram spans e passam por aqui.
    beforeSendSpan: (span) => scrubSpan(span),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
  });
}
