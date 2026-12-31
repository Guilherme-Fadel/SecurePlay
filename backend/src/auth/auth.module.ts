import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './auth.guard';
import { UsuarioModule } from '../usuario/usuario.module';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { PassportModule } from '@nestjs/passport';
import { JwtStrategy } from './jwt.strategy';
import { ConfigService } from '@nestjs/config';
import { RedisModule } from 'src/redis/redis.module';
import { RegistrationModule } from '../registration/registration.module';
import { SessoesRevogadasService } from './sessoes-revogadas.service';
import { SocketSessionService } from './socket-session.service';
import { LoginAttemptsService } from './login-attempts.service';
import { MfaController } from './mfa/mfa.controller';
import { MfaService } from './mfa/mfa.service';
import { MfaStore } from './mfa/mfa.store';
import {
  MfaRecoveryAdminController,
  MfaRecoveryController,
} from './mfa/mfa-recovery.controller';
import { MfaRecoveryService } from './mfa/mfa-recovery.service';
import { DefinirSenhaController } from './definir-senha.controller';

@Module({
  imports: [
    RedisModule,
    RegistrationModule,
    UsuarioModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.get<string>('JWT_SECRET')?.trim();
        if (!secret || secret.length < 32) {
          throw new Error(
            'JWT_SECRET deve estar definido e ter ao menos 32 caracteres',
          );
        }

        return {
          global: true,
          secret,
          signOptions: { expiresIn: '2h' },
        };
      },
    }),
  ],
  providers: [
    AuthService,
    JwtStrategy,
    JwtAuthGuard,
    SessoesRevogadasService,
    SocketSessionService,
    LoginAttemptsService,
    MfaStore,
    MfaService,
    MfaRecoveryService,
  ],
  controllers: [
    AuthController,
    DefinirSenhaController,
    MfaController,
    MfaRecoveryController,
    MfaRecoveryAdminController,
  ],
  exports: [
    AuthService,
    JwtAuthGuard,
    SessoesRevogadasService,
    JwtModule,
    SocketSessionService,
  ],
})
export class AuthModule {}
