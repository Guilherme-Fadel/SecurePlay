// Precisa ser o primeiro import: o Sentry instrumenta os módulos carregados depois.
import './instrument';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ValidationPipe } from '@nestjs/common';
import { SocketIoAdapter } from './gateway/socket-io.adapter';
import fastifyCookie from '@fastify/cookie';
import {
  getAllowedOrigins,
  isAllowedOrigin,
  isDevEnvironment,
  isLocalOrigin,
} from './config/origins';
import { trustProxyFromEnv } from './config/trust-proxy';
import { registerSecurityHeaders } from './common/security/security-headers';
import { registrarLimiteSemRota } from './common/security/limite-sem-rota';
import { SafeExceptionFilter } from './common/filters/safe-exception.filter';
import {
  AppLogger,
  fastifyObservabilityOptions,
} from './observability/app-logger';
import {
  registerRequestId,
  REQUEST_ID_HEADER,
} from './observability/request-id';
import { AquecimentoService } from './aquecimento/aquecimento.service';
import { MetricasService } from './saude/metricas.service';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      trustProxy: trustProxyFromEnv(),
      ...fastifyObservabilityOptions(),
    }),
    { bufferLogs: true },
  );
  app.useLogger(new AppLogger());

  await app.register(fastifyCookie);
  registerSecurityHeaders(app.getHttpAdapter().getInstance());
  registerRequestId(app.getHttpAdapter().getInstance());
  // Robôs que varrem endereços inexistentes: o ThrottlerGuard não roda sem rota casada.
  registrarLimiteSemRota(app.getHttpAdapter().getInstance());
  // Painel de saúde: contadores em memória por resposta, enviados ao Redis em lote.
  const metricas = app.get(MetricasService);
  metricas.registrar(app.getHttpAdapter().getInstance());

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(
    new SafeExceptionFilter(app.get(HttpAdapterHost).httpAdapter, (erro) =>
      metricas.registrarErro(erro),
    ),
  );

  const allowedOrigins = getAllowedOrigins();
  const allowLocalDev = isDevEnvironment();

  app.enableCors({
    origin: (origin, callback) => {
      // Requisicoes sem origin (curl, mobile, same-origin) sao liberadas.
      if (!origin) {
        callback(null, true);
        return;
      }

      // Em desenvolvimento libera qualquer localhost/127.0.0.1 em qualquer porta.
      if (allowLocalDev && isLocalOrigin(origin)) {
        callback(null, true);
        return;
      }

      callback(null, isAllowedOrigin(origin, allowedOrigins));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    exposedHeaders: [REQUEST_ID_HEADER],
    credentials: true,
  });

  app.useWebSocketAdapter(new SocketIoAdapter(app));

  // Em produção, a porta só abre com a API aquecida (até 20 s); ver AquecimentoService.
  if (process.env.NODE_ENV === 'production') {
    await app.init();
    await app.get(AquecimentoService).aquecer();
  }

  const port = Number(process.env.PORT || 3001);
  await app.listen(port, '0.0.0.0');
}
void bootstrap();
