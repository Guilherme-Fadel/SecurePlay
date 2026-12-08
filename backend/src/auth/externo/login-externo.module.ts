import { Module } from '@nestjs/common';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { DatabaseModule } from '../../database/database.molule';
import { RedisModule } from '../../redis/redis.module';
import { UsuarioModule } from '../../usuario/usuario.module';
import { AuthModule } from '../auth.module';
import {
  LoginExternoAdminController,
  LoginExternoController,
} from './login-externo.controller';
import { LoginExternoService } from './login-externo.service';
import { VinculosStore } from './vinculos.store';

/** Login pela escola (A8): Google Workspace; estrutura pronta para outros provedores OIDC. */
@Module({
  imports: [AuthModule, DatabaseModule, RedisModule, UsuarioModule],
  controllers: [LoginExternoController, LoginExternoAdminController],
  providers: [LoginExternoService, VinculosStore, AdminAuditService],
})
export class LoginExternoModule {}
