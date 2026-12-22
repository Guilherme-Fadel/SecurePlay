import { ExecutionContext } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../auth/roles.enum';
import { RolesGuard } from '../auth/roles.guard';
import { PainelSaudeController } from './painel-saude.controller';
import { PainelSaudeService } from './painel-saude.service';

/** A10: painel de saúde só para a plataforma, sem cache e com limite de taxa. */
describe('HTTP — painel de saúde', () => {
  let app: NestFastifyApplication;
  let papel: Role | undefined;
  const service = {
    painel: jest.fn().mockResolvedValue({ indisponiveis: [] }),
    serie: jest.fn((janela: string) =>
      Promise.resolve({ janela, pontos: [], indisponivel: false }),
    ),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    papel = Role.PLATFORM_ADMIN;
    const module = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'short', ttl: 60000, limit: 100 }]),
      ],
      controllers: [PainelSaudeController],
      providers: [
        { provide: PainelSaudeService, useValue: service },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate(context: ExecutionContext) {
              const request = context
                .switchToHttp()
                .getRequest<{ user?: unknown }>();
              request.user = papel ? { userId: 1, role: papel } : undefined;
              return true;
            },
          },
        },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  const get = (url: string) => app.inject({ method: 'GET', url });

  it('platform_admin lê o painel sem cache', async () => {
    const resposta = await get('/platform/admin/saude');
    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['cache-control']).toBe('private, no-store');
    expect(service.painel).toHaveBeenCalledTimes(1);
  });

  it.each([Role.ADMIN, Role.TEACHER, Role.USER, undefined])(
    '%s não acessa o painel nem a série',
    async (outro) => {
      papel = outro;
      expect((await get('/platform/admin/saude')).statusCode).toBe(403);
      expect(
        (await get('/platform/admin/saude/serie?janela=1h')).statusCode,
      ).toBe(403);
      expect(service.painel).not.toHaveBeenCalled();
      expect(service.serie).not.toHaveBeenCalled();
    },
  );

  it('série aceita 1h (padrão) e 24h; outra janela é 400', async () => {
    expect((await get('/platform/admin/saude/serie')).statusCode).toBe(200);
    const resposta = await get('/platform/admin/saude/serie?janela=24h');
    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['cache-control']).toBe('private, no-store');
    expect(service.serie.mock.calls.map(([j]) => j)).toEqual(['1h', '24h']);
    for (const janela of ['7d', '1h;DROP', '__proto__'])
      expect(
        (await get(`/platform/admin/saude/serie?janela=${janela}`)).statusCode,
      ).toBe(400);
    expect(service.serie).toHaveBeenCalledTimes(2);
  });

  it('limite de taxa modesto: a 21ª leitura no minuto é 429', async () => {
    for (let i = 0; i < 20; i++)
      expect((await get('/platform/admin/saude')).statusCode).toBe(200);
    expect((await get('/platform/admin/saude')).statusCode).toBe(429);
  });
});
