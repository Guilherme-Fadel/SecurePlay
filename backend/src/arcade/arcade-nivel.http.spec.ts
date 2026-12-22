import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../auth/roles.enum';
import { RolesGuard } from '../auth/roles.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import { ArcadeController } from './arcade.controller';
import { ArcadeService } from './arcade.service';

/** J8: o cliente nunca escolhe a dificuldade da partida pontuada. */
describe('HTTP — nível do arcade vem do servidor', () => {
  let app: NestFastifyApplication;
  const service = {
    start: jest.fn().mockResolvedValue({ runId: 'r', nivel: { nivel: 1 } }),
    submit: jest.fn().mockResolvedValue({ score: 100 }),
    listGames: jest.fn().mockResolvedValue([]),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'short', ttl: 60000, limit: 100 }]),
      ],
      controllers: [ArcadeController],
      providers: [
        { provide: ArcadeService, useValue: service },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate(context: ExecutionContext) {
              const request = context
                .switchToHttp()
                .getRequest<{ user?: unknown }>();
              request.user = { userId: 3, role: Role.USER };
              return true;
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

  const post = (url: string, payload: unknown) =>
    app.inject({
      method: 'POST',
      url,
      payload: payload as never,
      headers: { origin: 'http://localhost:5173' },
    });

  it('start ignora nível, faixa ou dificuldade mandados pelo aluno', async () => {
    const resposta = await post('/arcade/games/quiz-relampago/start?nivel=3', {
      nivel: 3,
      faixa: '9-10',
      dificuldade: { nivel: 3, travado: true },
    });
    expect(resposta.statusCode).toBe(201);
    expect(service.start).toHaveBeenCalledWith(3, 'quiz-relampago');
    expect(service.start.mock.calls[0]).toHaveLength(2);
  });

  it('submit descarta campos de nível no corpo', async () => {
    await post('/arcade/runs/0b5c4a8e-2f1d-4d5e-9a0b-6c7d8e9f0a1b/submit', {
      quizAnswers: [{ questionId: 1, selectedIndex: 0 }],
      nivel: 3,
      acerto: 100,
      dificuldade: { nivel: 1 },
    });
    const [chamada] = service.submit.mock.calls as unknown as Array<
      [number, string, Record<string, unknown>]
    >;
    const dto = chamada[2];
    for (const campo of ['nivel', 'acerto', 'dificuldade'])
      expect(dto).not.toHaveProperty(campo);
    expect(dto.quizAnswers).toHaveLength(1);
  });
});
