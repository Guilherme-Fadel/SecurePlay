/**
 * Conexão MySQL/TiDB compartilhada pelos scripts .cjs de banco.
 *
 * Segue as mesmas regras do data source do TypeORM
 * (src/database/database.providers.ts), para que um script nunca conecte sem
 * TLS onde a API e as migrações conectam com TLS:
 * - DB_SSL liga o TLS (padrão: ligado quando NODE_ENV=production);
 * - DB_SSL_REJECT_UNAUTHORIZED valida o certificado (padrão: true);
 * - DB_CA_CERT_BASE64 traz uma CA própria, opcional.
 */
function envFlag(name, fallback, env = process.env) {
  const value = String(env[name] ?? '').trim().toLowerCase();
  if (!value) return fallback;
  return value === 'true' || value === '1' || value === 'yes';
}

function dbSslOptions(env = process.env) {
  if (!envFlag('DB_SSL', env.NODE_ENV === 'production', env)) return undefined;
  const encodedCa = env.DB_CA_CERT_BASE64?.trim();
  const ca = encodedCa ? Buffer.from(encodedCa, 'base64').toString('utf8') : undefined;
  return {
    rejectUnauthorized: envFlag('DB_SSL_REJECT_UNAUTHORIZED', true, env),
    ...(ca ? { ca } : {}),
  };
}

function dbConnectionOptions(extra = {}, env = process.env) {
  return {
    host: env.DB_HOST,
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    ssl: dbSslOptions(env),
    ...extra,
  };
}

function createDbConnection(extra = {}, mysql = require('mysql2/promise')) {
  return mysql.createConnection(dbConnectionOptions(extra));
}

module.exports = { envFlag, dbSslOptions, dbConnectionOptions, createDbConnection };
