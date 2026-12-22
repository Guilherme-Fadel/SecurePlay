import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { AdminAchievementsController } from './admin-achievements.controller';
import { AdminAchievementsService } from './admin-achievements.service';
import { RolesGuard } from '../auth/roles.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import { Role } from '../auth/roles.enum';

const VALID = {
  name: 'Aprendiz de palavras',
  slug: 'aprendiz-de-palavras',
  description: 'Conclua 10 aulas.',
  category: 'specialist',
  rarity: 'rare',
  requirementType: 'lessons_completed',
  requirementValue: 10,
  prerequisiteSlug: null,
  rewardPrestige: 3,
  tier: 2,
  orderIndex: 65,
  secret: false,
  art: 'galeria:especialista-dedicado',
};

// Identidade é fixture: o teste cobre RolesGuard e validação de DTO, não JWT/CSRF.
describe('HTTP — editor de conquistas', () => {
  let app: NestFastifyApplication;
  const service = {
    list: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    options: jest.fn().mockResolvedValue([]),
    previewCount: jest.fn().mockResolvedValue({ available: true, count: 3 }),
    create: jest.fn().mockResolvedValue({ id: 1 }),
    update: jest.fn().mockResolvedValue({ id: 1 }),
    publish: jest.fn().mockResolvedValue({ id: 1, active: true }),
    archive: jest.fn().mockResolvedValue({ id: 1, active: false }),
    remove: jest.fn().mockResolvedValue({ ok: true }),
  };
  const identities = new Map([
    [1, { userId: 1, role: Role.ADMIN, empresa_id: 10 }],
    [2, { userId: 2, role: Role.TEACHER, empresa_id: 10 }],
    [3, { userId: 3, role: Role.USER, empresa_id: 10 }],
    [9, { userId: 9, role: Role.PLATFORM_ADMIN, empresa_id: null }],
  ]);
  const headers = (user: string) => ({
    origin: 'http://localhost:5173',
    'x-fixture-user': user,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [AdminAchievementsController],
      providers: [
        { provide: AdminAchievementsService, useValue: service },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate(context: ExecutionContext) {
              const request = context.switchToHttp().getRequest<{
                user?: unknown;
                headers: Record<string, string>;
              }>();
              request.user = identities.get(
                Number(request.headers['x-fixture-user']),
              );
              return !!request.user;
            },
          },
        },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: CsrfGuard },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it.each([
    ['GET', '/admin/achievements'],
    ['GET', '/admin/achievements/options'],
    ['POST', '/admin/achievements/preview'],
    ['POST', '/admin/achievements'],
    ['PATCH', '/admin/achievements/1'],
    ['POST', '/admin/achievements/1/publish'],
    ['POST', '/admin/achievements/1/archive'],
    ['DELETE', '/admin/achievements/1'],
  ] as const)(
    'barra admin de escola, professor e aluno em %s %s',
    async (method, url) => {
      for (const user of ['1', '2', '3']) {
        const result = await app.inject({
          method,
          url,
          headers: headers(user),
          payload: method === 'GET' || method === 'DELETE' ? undefined : VALID,
        });
        expect(result.statusCode).toBe(403);
      }
      for (const fn of Object.values(service))
        expect(fn).not.toHaveBeenCalled();
    },
  );

  it('platform_admin lista com filtros; categoria ou estado desconhecido é 400', async () => {
    const ok = await app.inject({
      method: 'GET',
      url: '/admin/achievements?page=2&search=aula&category=specialist&status=inactive',
      headers: headers('9'),
    });
    expect(ok.statusCode).toBe(200);
    expect(service.list).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 2,
        search: 'aula',
        category: 'specialist',
        status: 'inactive',
      }),
    );
    for (const url of [
      '/admin/achievements?category=hacker',
      '/admin/achievements?status=archived',
    ]) {
      const bad = await app.inject({
        method: 'GET',
        url,
        headers: headers('9'),
      });
      expect(bad.statusCode).toBe(400);
    }
    expect(service.list).toHaveBeenCalledTimes(1);
  });

  it('cria e edita com o ator da sessão e o corpo validado', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/admin/achievements',
      headers: headers('9'),
      payload: { ...VALID, extra: 'descartado' },
    });
    expect(created.statusCode).toBe(201);
    expect(service.create).toHaveBeenCalledWith(9, VALID);
    const updated = await app.inject({
      method: 'PATCH',
      url: '/admin/achievements/4',
      headers: headers('9'),
      payload: VALID,
    });
    expect(updated.statusCode).toBe(200);
    expect(service.update).toHaveBeenCalledWith(9, 4, VALID);
  });

  it.each([
    [{ requirementType: 'xp_season' }],
    [{ requirementType: 'eval' }],
    [{ requirementValue: 0 }],
    [{ requirementValue: 2.5 }],
    [{ rewardPrestige: 21 }],
    [{ rewardPrestige: -1 }],
    [{ slug: 'Com Espaço' }],
    [{ category: 'hacker' }],
    [{ prerequisiteSlug: '../x' }],
    [{ tier: 0 }],
  ])('recusa corpo inválido %p antes do serviço', async (patch) => {
    const result = await app.inject({
      method: 'POST',
      url: '/admin/achievements',
      headers: headers('9'),
      payload: { ...VALID, ...patch },
    });
    expect(result.statusCode).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('prévia, publicar, desativar e excluir', async () => {
    const preview = await app.inject({
      method: 'POST',
      url: '/admin/achievements/preview',
      headers: headers('9'),
      payload: { requirementType: 'arcade_plays', requirementValue: 5 },
    });
    expect(preview.statusCode).toBe(201);
    expect(preview.json()).toEqual({ available: true, count: 3 });
    const badPreview = await app.inject({
      method: 'POST',
      url: '/admin/achievements/preview',
      headers: headers('9'),
      payload: { requirementType: 'rank', requirementValue: 5 },
    });
    expect(badPreview.statusCode).toBe(400);
    expect(service.previewCount).toHaveBeenCalledTimes(1);

    for (const [url, fn] of [
      ['/admin/achievements/3/publish', service.publish],
      ['/admin/achievements/3/archive', service.archive],
    ] as const) {
      const result = await app.inject({
        method: 'POST',
        url,
        headers: headers('9'),
      });
      expect(result.statusCode).toBe(201);
      expect(fn).toHaveBeenCalledWith(9, 3);
    }
    const removed = await app.inject({
      method: 'DELETE',
      url: '/admin/achievements/3',
      headers: headers('9'),
    });
    expect(removed.statusCode).toBe(200);
    expect(service.remove).toHaveBeenCalledWith(9, 3);
    const badId = await app.inject({
      method: 'DELETE',
      url: '/admin/achievements/abc',
      headers: headers('9'),
    });
    expect(badId.statusCode).toBe(400);
  });
});
