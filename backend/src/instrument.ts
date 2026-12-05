// Importado antes de qualquer outro módulo em main.ts: o Sentry precisa instrumentar
// http/mysql2/ioredis antes de eles serem carregados. Sem SENTRY_DSN nada é carregado.
import { initSentry } from './observability/sentry';

initSentry();
