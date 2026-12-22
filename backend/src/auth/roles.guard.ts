import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';
import { Role } from './roles.enum';
import { ESCRITA_DA_PROPRIA_CONTA, metodoDeLeitura } from './permissoes';

export const SOMENTE_LEITURA = 'Acesso somente leitura';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const alvos = [context.getHandler(), context.getClass()];
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(
      ROLES_KEY,
      alvos,
    );
    const request = context
      .switchToHttp()
      .getRequest<{ method?: string; user?: { role?: Role } }>();
    const { user } = request;

    // Suporte é só leitura: qualquer escrita é recusada aqui, mesmo em rota sem
    // `@Roles`, exceto as que só mexem na própria conta.
    if (
      user?.role === Role.SUPPORT &&
      !metodoDeLeitura(request.method) &&
      !this.reflector.getAllAndOverride<boolean>(
        ESCRITA_DA_PROPRIA_CONTA,
        alvos,
      )
    )
      throw new ForbiddenException(SOMENTE_LEITURA);

    if (!requiredRoles) {
      return true;
    }

    if (!user || !user.role) {
      throw new ForbiddenException('Acesso negado');
    }

    if (!requiredRoles.includes(user.role)) {
      throw new ForbiddenException('Acesso negado');
    }

    return true;
  }
}
