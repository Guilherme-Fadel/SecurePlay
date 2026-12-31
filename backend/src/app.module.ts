import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { LoginExternoModule } from './auth/externo/login-externo.module';
import { UsuarioModule } from './usuario/usuario.module';
import { ConfigModule } from '@nestjs/config/dist/config.module';
import { BenefitsModule } from './benefits/benefits.module';
import { NotificationModule } from './notification/notification.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { ChallengeModule } from './challenge/challenge.module';
import { ConteudoModule } from './conteudo/conteudo.module';
import { ArcadeModule } from './arcade/arcade.module';
import { AdminModule } from './admin/admin.module';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './auth/auth.guard';
import { RolesGuard } from './auth/roles.guard';
import { RedisModule } from './redis/redis.module';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AppGateway } from './gateway/app.gateway';
import { ThrottlerModule } from '@nestjs/throttler';
import { AquecimentoModule } from './aquecimento/aquecimento.module';
import { RedisThrottlerStorage } from './redis/redis-throttler.storage';
import { AchievementsModule } from './achievements/achievements.module';
import { AppThrottlerGuard } from './common/security/app-throttler.guard';
import { limitesDeRequisicao } from './common/security/memoria-throttler.storage';
import { CsrfGuard } from './auth/csrf.guard';
import { FeatureGuard } from './common/features/feature.guard';
import { CompanyFeaturesModule } from './common/features/company-features.module';
import { RegistrationModule } from './registration/registration.module';
import { TrialAccessGuard } from './registration/trial-access.guard';
import { DatabaseModule } from './database/database.molule';
import { TurmaModule } from './turma/turma.module';
import { sentryModules } from './observability/sentry';
import { HealthModule } from './health/health.module';
import { CertificadoModule } from './certificado/certificado.module';
import { ResponsaveisModule } from './responsaveis/responsaveis.module';
import { RelatoriosEmailModule } from './relatorios-email/relatorios-email.module';
import { AoVivoModule } from './ao-vivo/ao-vivo.module';
import { SaudeModule } from './saude/saude.module';
import { PainelSaudeModule } from './saude/painel-saude.module';

@Module({
  imports: [
    // SentryModule só com SENTRY_DSN (ver observability/sentry.ts).
    ...sentryModules(),
    EventEmitterModule.forRoot(),
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        storage: limitesDeRequisicao(storage),
        throttlers: [
          { name: 'short', ttl: 1000, limit: 10 },
          { name: 'medium', ttl: 10000, limit: 50 },
          { name: 'long', ttl: 60000, limit: 200 },
        ],
      }),
    }),
    RedisModule,
    DatabaseModule,
    AuthModule,
    LoginExternoModule,
    UsuarioModule,
    BenefitsModule,
    NotificationModule,
    ChallengeModule,
    ConteudoModule,
    DashboardModule,
    ArcadeModule,
    AdminModule,
    CompanyFeaturesModule,
    RegistrationModule,
    AchievementsModule,
    TurmaModule,
    HealthModule,
    CertificadoModule,
    ResponsaveisModule,
    RelatoriosEmailModule,
    AoVivoModule,
    SaudeModule,
    PainelSaudeModule,
    AquecimentoModule,
    ConfigModule.forRoot({
      isGlobal: true,
    }),
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: TrialAccessGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: FeatureGuard,
    },
    AppGateway,
  ],
})
export class AppModule {}
