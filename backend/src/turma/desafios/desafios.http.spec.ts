import {
  ExecutionContext,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../../auth/roles.enum';
import { RolesGuard } from '../../auth/roles.guard';
import { CsrfGuard } from '../../auth/csrf.guard';
import {
  DesafiosController,
  MeuDesafioController,
} from './desafios.controller';
import { DesafiosService } from './desafios.service';
import { MeuDesafioService } from './meu-desafio.service';

const identidades = new Map([
  [1, { userId: 1, role: Role.ADMIN }],
  [3, { userId: 3, role: Role.USER }],
  [5, { userId: 5, role: Role.TEACHER }],
  [9, { userId: 9, role: Role.PLATFORM_ADMIN }],
]);

describe('HTTP — desafio da semana', () => {
  let app: NestFastifyApplication;
  const service = {
    listar: jest.fn().mockResolvedValue({ items: [] }),
    opcoes: jest.fn().mockResolvedValue({ jogos: [], semanas: [] }),
    criar: jest.fn().mockResolvedValue({ id: 1 }),
    detalhe: jest.fn().mockResolvedValue({ contribuicoes: [] }),
    editar: jest.fn().mockResolvedValue({ id: 1 }),
    cancelar: jest.fn().mockResolvedValue({ id: 1 }),
  };
  const meu = {
    ver: jest.fn().mockResolvedValue({ atual: null, medalhas: [] }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [DesafiosController, MeuDesafioController],
      providers: [
        { provide: DesafiosService, useValue: service },
        { provide: MeuDesafioService, useValue: meu },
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
    method: 'GET' | 'POST' | 'PUT',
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

  const valido = {
    game_key: 'quiz-relampago',
    meta: 40,
    semana_inicio: '2026-12-07',
  };

  it('professor, admin e plataforma usam as rotas; o ator vem da sessão', async () => {
    for (const usuario of [5, 1, 9]) {
      expect(
        (await chamar('GET', '/turmas/7/desafios', usuario)).statusCode,
      ).toBe(200);
      expect(service.listar).toHaveBeenLastCalledWith(usuario, 7, {});
    }
    expect(
      (await chamar('GET', '/turmas/7/desafios/opcoes', 5)).statusCode,
    ).toBe(200);
    expect(service.opcoes).toHaveBeenCalledWith(5, 7);
    expect((await chamar('GET', '/turmas/7/desafios/4', 5)).statusCode).toBe(
      200,
    );
    expect(service.detalhe).toHaveBeenCalledWith(5, 7, 4);
    expect(
      (await chamar('POST', '/turmas/7/desafios/4/cancelar', 5)).statusCode,
    ).toBe(201);
    expect(service.cancelar).toHaveBeenCalledWith(5, 7, 4);
  });

  it('aluno não usa as rotas de gestão (403)', async () => {
    const respostas = await Promise.all([
      chamar('GET', '/turmas/7/desafios', 3),
      chamar('GET', '/turmas/7/desafios/opcoes', 3),
      chamar('POST', '/turmas/7/desafios', 3, valido),
      chamar('GET', '/turmas/7/desafios/4', 3),
      chamar('PUT', '/turmas/7/desafios/4', 3, { meta: 10 }),
      chamar('POST', '/turmas/7/desafios/4/cancelar', 3),
    ]);
    expect(respostas.map((r) => r.statusCode)).toEqual([
      403, 403, 403, 403, 403, 403,
    ]);
    expect(Object.values(service).every((fn) => !fn.mock.calls.length)).toBe(
      true,
    );
  });

  it('desafio do aluno é só do aluno e não recebe id pela URL', async () => {
    expect((await chamar('GET', '/minhas-turmas/desafio', 3)).statusCode).toBe(
      200,
    );
    expect(meu.ver).toHaveBeenCalledWith(3);
    for (const usuario of [1, 5, 9])
      expect(
        (await chamar('GET', '/minhas-turmas/desafio', usuario)).statusCode,
      ).toBe(403);
    expect(
      (await chamar('GET', '/minhas-turmas/desafio?usuario=99', 3)).statusCode,
    ).toBe(200);
    expect(meu.ver).toHaveBeenLastCalledWith(3);
  });

  it('turma de outro professor ou escola responde 404 genérico do serviço', async () => {
    service.detalhe.mockRejectedValueOnce(
      new NotFoundException('Turma não encontrada'),
    );
    const resposta = await chamar('GET', '/turmas/99/desafios/4', 5);
    expect(resposta.statusCode).toBe(404);
    expect(resposta.json()).toMatchObject({ message: 'Turma não encontrada' });
  });

  it('cria com corpo validado e campos extras descartados', async () => {
    const resposta = await chamar('POST', '/turmas/7/desafios', 5, {
      ...valido,
      turma_id: 99,
      criado_por: 1,
      status: 'concluido',
      total_final: 500,
    });
    expect(resposta.statusCode).toBe(201);
    expect(service.criar).toHaveBeenCalledWith(5, 7, valido);
  });

  it('recusa corpo inválido (400)', async () => {
    const invalidos = [
      {},
      { ...valido, game_key: undefined },
      { ...valido, game_key: '../../etc' },
      { ...valido, game_key: 'x'.repeat(41) },
      { ...valido, meta: 4 },
      { ...valido, meta: 501 },
      { ...valido, meta: 10.5 },
      { ...valido, meta: '40' },
      { ...valido, semana_inicio: undefined },
      { ...valido, semana_inicio: '07/12/2026' },
      { ...valido, semana_inicio: '2026-12-07T00:00:00Z' },
    ];
    for (const corpo of invalidos)
      expect(
        (await chamar('POST', '/turmas/7/desafios', 5, corpo)).statusCode,
      ).toBe(400);
    expect(service.criar).not.toHaveBeenCalled();
  });

  it('edita só a meta; ids inválidos na URL dão 400', async () => {
    expect(
      (
        await chamar('PUT', '/turmas/7/desafios/4', 5, {
          meta: 30,
          game_key: 'outro',
        })
      ).statusCode,
    ).toBe(200);
    expect(service.editar).toHaveBeenCalledWith(5, 7, 4, { meta: 30 });
    expect(
      (await chamar('PUT', '/turmas/7/desafios/4', 5, { meta: 1 })).statusCode,
    ).toBe(400);
    expect((await chamar('GET', '/turmas/abc/desafios', 5)).statusCode).toBe(
      400,
    );
    expect((await chamar('GET', '/turmas/7/desafios/x', 5)).statusCode).toBe(
      400,
    );
  });
});
