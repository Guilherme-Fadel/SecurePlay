import { Reflector } from '@nestjs/core';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { RolesGuard } from '../../auth/roles.guard';
import { Role } from '../../auth/roles.enum';
import {
  AdminPainelController,
  PlatformAdminPainelController,
} from './admin-painel.controller';
import type { AdminPainelService } from './admin-painel.service';

const contexto = (
  controller: object,
  handler: (...args: never[]) => unknown,
  role: string,
) =>
  ({
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user: { userId: 1, role } }) }),
  }) as unknown as ExecutionContext;

describe('Painel administrativo: perfis e escopo', () => {
  const guard = new RolesGuard(new Reflector());
  const admin = AdminPainelController.prototype.obterPainel.bind(null) as never;
  const plataforma =
    PlatformAdminPainelController.prototype.obterPainelDaPlataforma.bind(
      null,
    ) as never;
  const empresa =
    PlatformAdminPainelController.prototype.obterPainelDaEmpresa.bind(
      null,
    ) as never;

  it.each([Role.USER, Role.TEACHER, Role.PLATFORM_ADMIN])(
    'painel da instituição recusa %s',
    (role) => {
      expect(() =>
        guard.canActivate(contexto(AdminPainelController, admin, role)),
      ).toThrow(ForbiddenException);
    },
  );

  it.each([Role.USER, Role.TEACHER, Role.ADMIN])(
    'painéis da plataforma recusam %s',
    (role) => {
      for (const handler of [plataforma, empresa]) {
        expect(() =>
          guard.canActivate(
            contexto(PlatformAdminPainelController, handler, role),
          ),
        ).toThrow(ForbiddenException);
      }
    },
  );

  it('libera cada painel só para o próprio perfil', () => {
    expect(
      guard.canActivate(contexto(AdminPainelController, admin, Role.ADMIN)),
    ).toBe(true);
    expect(
      guard.canActivate(
        contexto(
          PlatformAdminPainelController,
          plataforma,
          Role.PLATFORM_ADMIN,
        ),
      ),
    ).toBe(true);
  });

  it('administrador da instituição consulta pela própria conta, nunca por um id vindo da requisição', async () => {
    const service = { painelDoAdministrador: jest.fn().mockResolvedValue({}) };
    await new AdminPainelController(
      service as unknown as AdminPainelService,
    ).obterPainel({ user: { userId: 42 } }, '30');
    expect(service.painelDoAdministrador).toHaveBeenCalledWith(42, 30);
  });
});
