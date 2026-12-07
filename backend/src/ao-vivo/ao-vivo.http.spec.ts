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
import { AoVivoController } from './ao-vivo.controller';
import { AoVivoService } from './ao-vivo.service';
import { AoVivoRegistroService } from './ao-vivo-registro.service';

const identidades = new Map([
  [1, { userId: 1, role: Role.ADMIN }],
  [3, { userId: 3, role: Role.USER }],
  [5, { userId: 5, role: Role.TEACHER }],
  [9, { userId: 9, role: Role.PLATFORM_ADMIN }],
]);
const SALA = '0b6f0b5e-3c1d-4d7e-9a43-6f1e2c3b4a5d';

describe('HTTP — modo ao vivo', () => {
  let app: NestFastifyApplication;
  const service = {
    opcoes: jest.fn().mockResolvedValue({ aulas: [], temas: [] }),
    salaAberta: jest.fn().mockResolvedValue(null),
    criar: jest.fn().mockResolvedValue({ id: SALA, codigo: '123456' }),
    encerrarPelaTurma: jest.fn().mockResolvedValue({ registro_id: 7 }),
  };
  const registro = {
    listar: jest.fn().mockResolvedValue({ items: [] }),
    detalhe: jest.fn().mockResolvedValue({ id: 7 }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [AoVivoController],
      providers: [
        { provide: AoVivoService, useValue: service },
        { provide: AoVivoRegistroService, useValue: registro },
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

  const chamar = (
    method: 'GET' | 'POST',
    url: string,
    usuario: number,
    payload?: unknown,
  ) =>
    app.inject({
      method,
      url,
      payload: payload as never,
      headers: {
        origin: 'http://localhost:5173',
        'x-fixture-user': String(usuario),
      },
    });

  it('professor, admin e plataforma usam as rotas; o ator vem da sessão', async () => {
    for (const usuario of [5, 1, 9]) {
      expect(
        (await chamar('GET', '/turmas/7/ao-vivo/opcoes', usuario)).statusCode,
      ).toBe(200);
      expect(service.opcoes).toHaveBeenLastCalledWith(usuario, 7);
    }
    const aberta = await chamar('GET', '/turmas/7/ao-vivo/aberta', 5);
    expect(aberta.json()).toEqual({ sala: null });
    expect(service.salaAberta).toHaveBeenCalledWith(5, 7);
    const criada = await chamar('POST', '/turmas/7/ao-vivo', 5, {
      fonte: 'aula',
      fonte_id: 12,
      tempo: 30,
      turma_id: 99,
      criado_por: 1,
    });
    expect(criada.statusCode).toBe(201);
    expect(service.criar).toHaveBeenCalledWith(5, 7, {
      fonte: 'aula',
      fonte_id: 12,
      tempo: 30,
    });
    expect(
      (await chamar('POST', `/turmas/7/ao-vivo/${SALA}/encerrar`, 5))
        .statusCode,
    ).toBe(200);
    expect(service.encerrarPelaTurma).toHaveBeenCalledWith(5, 7, SALA);
    expect(
      (await chamar('GET', '/turmas/7/ao-vivo/salas?page=2', 1)).statusCode,
    ).toBe(200);
    expect(registro.listar).toHaveBeenCalledWith(1, 7, { page: 2 });
    expect(
      (await chamar('GET', '/turmas/7/ao-vivo/salas/4', 9)).statusCode,
    ).toBe(200);
    expect(registro.detalhe).toHaveBeenCalledWith(9, 7, 4);
  });

  it('aluno não usa as rotas de gestão', async () => {
    for (const [method, url] of [
      ['GET', '/turmas/7/ao-vivo/opcoes'],
      ['GET', '/turmas/7/ao-vivo/aberta'],
      ['POST', '/turmas/7/ao-vivo'],
      ['GET', '/turmas/7/ao-vivo/salas'],
      ['GET', '/turmas/7/ao-vivo/salas/1'],
    ] as const)
      expect(
        (await chamar(method, url, 3, { fonte: 'aula', fonte_id: 1 }))
          .statusCode,
      ).toBe(403);
    expect(service.criar).not.toHaveBeenCalled();
    expect(registro.listar).not.toHaveBeenCalled();
  });

  it.each([
    [{ fonte: 'arcade', fonte_id: 1 }],
    [{ fonte: 'aula', fonte_id: 0 }],
    [{ fonte: 'aula', fonte_id: 1, tempo: 15 }],
    [{ fonte: 'banco', fonte_id: 1, quantidade: 16 }],
    [{ fonte: 'banco' }],
  ])('corpo inválido na criação: %p', async (corpo) => {
    expect(
      (await chamar('POST', '/turmas/7/ao-vivo', 5, corpo)).statusCode,
    ).toBe(400);
    expect(service.criar).not.toHaveBeenCalled();
  });

  it('ids malformados na URL', async () => {
    expect(
      (await chamar('POST', '/turmas/7/ao-vivo/nao-e-uuid/encerrar', 5))
        .statusCode,
    ).toBe(400);
    expect(
      (await chamar('GET', '/turmas/x/ao-vivo/opcoes', 5)).statusCode,
    ).toBe(400);
    expect(
      (await chamar('GET', '/turmas/7/ao-vivo/salas/abc', 5)).statusCode,
    ).toBe(400);
  });
});
