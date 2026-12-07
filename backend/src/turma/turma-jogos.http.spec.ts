import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../auth/roles.enum';
import { RolesGuard } from '../auth/roles.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import { TurmaJogosController } from './turma-jogos.controller';
import { TurmaJogosService } from './turma-jogos.service';

const identidades = new Map([
  [1, { userId: 1, role: Role.ADMIN }],
  [3, { userId: 3, role: Role.USER }],
  [5, { userId: 5, role: 'teacher' as Role }],
  [9, { userId: 9, role: Role.PLATFORM_ADMIN }],
]);

describe('HTTP — nível dos jogos da turma (J8)', () => {
  let app: NestFastifyApplication;
  const service = {
    definirNiveis: jest.fn().mockResolvedValue({
      faixa_etaria: '9-10',
      nivel_jogos: 2,
      niveis_jogos: {},
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [TurmaJogosController],
      providers: [
        { provide: TurmaJogosService, useValue: service },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate(context: ExecutionContext) {
              const request = context.switchToHttp().getRequest<{
                user?: unknown;
                headers: Record<string, string>;
              }>();
              request.user = identidades.get(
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

  const travar = (usuario: number, payload: unknown, turma = 7) =>
    app.inject({
      method: 'PUT',
      url: `/turmas/${turma}/jogos/nivel`,
      payload: payload as never,
      headers: {
        origin: 'http://localhost:5173',
        'x-fixture-user': String(usuario),
      },
    });

  it('aluno não trava nem destrava o nível da turma', async () => {
    const resposta = await travar(3, { nivel_jogos: 1 });
    expect(resposta.statusCode).toBe(403);
    expect(service.definirNiveis).not.toHaveBeenCalled();
  });

  it('professor, admin e plataforma chegam ao service com a própria identidade', async () => {
    for (const usuario of [5, 1, 9]) {
      expect((await travar(usuario, { nivel_jogos: 2 })).statusCode).toBe(200);
      expect(service.definirNiveis).toHaveBeenLastCalledWith(usuario, 7, {
        nivel_jogos: 2,
      });
    }
  });

  it('faixa etária não é alterada por esta rota (fica no formulário da gestão)', async () => {
    await travar(5, { faixa_etaria: '6-8', niveis_jogos: { termotech: 1 } });
    expect(service.definirNiveis).toHaveBeenCalledWith(5, 7, {
      niveis_jogos: { termotech: 1 },
    });
  });

  it('valida nível e formato das travas por jogo', async () => {
    expect((await travar(5, { nivel_jogos: 0 })).statusCode).toBe(400);
    expect((await travar(5, { nivel_jogos: 'difícil' })).statusCode).toBe(400);
    expect((await travar(5, { niveis_jogos: [1, 2] })).statusCode).toBe(400);
    expect((await travar(5, { niveis_jogos: 'x' })).statusCode).toBe(400);
    expect(service.definirNiveis).not.toHaveBeenCalled();
    expect((await travar(5, { nivel_jogos: null })).statusCode).toBe(200);
    expect(service.definirNiveis).toHaveBeenCalledWith(5, 7, {
      nivel_jogos: null,
    });
  });
});
