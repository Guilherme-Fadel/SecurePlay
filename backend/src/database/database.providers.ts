import { DataSource } from 'typeorm';

function envFlag(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  return value === 'true' || value === '1' || value === 'yes';
}

function envInt(name: string, fallback: number, min: number, max: number) {
  const value = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

export function createDatabaseDataSource(): DataSource {
  const isProduction = process.env.NODE_ENV === 'production';
  const useSsl = envFlag('DB_SSL', isProduction);
  const encodedCa = process.env.DB_CA_CERT_BASE64?.trim();
  const ca = encodedCa
    ? Buffer.from(encodedCa, 'base64').toString('utf8')
    : undefined;

  const poolSize = envInt('DB_POOL_SIZE', 10, 1, 50);

  const dataSource = new DataSource({
    type: 'mysql',
    timezone: '-03:00',
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '3306'),
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    entities: [__dirname + '/../**/*.entity{.ts,.js}'],
    migrations: [__dirname + '/migrations/[0-9]*{.ts,.js}'],
    migrationsRun: false,
    synchronize: envFlag('DB_SYNCHRONIZE', !isProduction),
    ssl: useSsl
      ? {
          rejectUnauthorized: envFlag('DB_SSL_REJECT_UNAUTHORIZED', true),
          ...(ca ? { ca } : {}),
        }
      : undefined,
    poolSize,
    extra: {
      waitForConnections: true,
      connectionLimit: poolSize,
      queueLimit: 0,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
      // Fecha conexões ociosas antes do corte do provedor (o TiDB Cloud derruba
      // conexões paradas há ~340 s no endpoint público): sem isso o pool entrega
      // uma conexão morta e a primeira consulta falha. O prazo fica perto do corte e o
      // pool inteiro pode ficar ocioso: reabrir conexões (TLS) a cada pausa de um minuto
      // deixava a primeira tela lenta com a CPU do plano gratuito.
      maxIdle: envInt('DB_POOL_MAX_IDLE', poolSize, 0, poolSize),
      idleTimeout: envInt('DB_POOL_IDLE_TIMEOUT_MS', 240_000, 1_000, 300_000),
    },
  });

  return dataSource;
}

export const databaseProviders = [
  {
    provide: 'DATA_SOURCE',
    useFactory: () => createDatabaseDataSource().initialize(),
  },
];
