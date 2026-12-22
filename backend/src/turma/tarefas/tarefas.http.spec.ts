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
  MinhasTarefasController,
  TarefasController,
} from './tarefas.controller';
import { TarefasService } from './tarefas.service';
import { MinhasTarefasService } from './minhas-tarefas.service';

const identidades = new Map([
  [1, { userId: 1, role: Role.ADMIN }],
  [3, { userId: 3, role: Role.USER }],
  [5, { userId: 5, role: Role.TEACHER }],
  [9, { userId: 9, role: Role.PLATFORM_ADMIN }],
]);

describe('HTTP — tarefas da turma', () => {
  let app: NestFastifyApplication;
  const service = {
    listar: jest.fn().mockResolvedValue({ items: [] }),
    opcoes: jest.fn().mockResolvedValue({ aulas: [], jogos: [] }),
    criar: jest.fn().mockResolvedValue({ id: 1 }),
    editar: jest.fn().mockResolvedValue({ id: 1 }),
    cancelar: jest.fn().mockResolvedValue({ id: 1 }),
    acompanhamento: jest.fn().mockResolvedValue({ alunos: [] }),
  };
  const minhas = {
    listar: jest.fn().mockResolvedValue({ pendentes: [], concluidas: [] }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [TarefasController, MinhasTarefasController],
      providers: [
        { provide: TarefasService, useValue: service },
        { provide: MinhasTarefasService, useValue: minhas },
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

  const prazo = '2026-12-20T18:00:00-03:00';

  it('professor, admin e plataforma usam as rotas; o ator vem da sessão', async () => {
    for (const usuario of [5, 1, 9]) {
      expect(
        (await chamar('GET', '/turmas/7/tarefas', usuario)).statusCode,
      ).toBe(200);
      expect(service.listar).toHaveBeenLastCalledWith(usuario, 7, {});
    }
    expect(
      (await chamar('GET', '/turmas/7/tarefas/opcoes', 5)).statusCode,
    ).toBe(200);
    expect(service.opcoes).toHaveBeenCalledWith(5, 7);
    expect(
      (await chamar('GET', '/turmas/7/tarefas/4/acompanhamento', 5)).statusCode,
    ).toBe(200);
    expect(service.acompanhamento).toHaveBeenCalledWith(5, 7, 4);
    expect(
      (await chamar('POST', '/turmas/7/tarefas/4/cancelar', 5)).statusCode,
    ).toBe(201);
    expect(service.cancelar).toHaveBeenCalledWith(5, 7, 4);
  });

  it('aluno não usa as rotas de gestão (403)', async () => {
    const respostas = await Promise.all([
      chamar('GET', '/turmas/7/tarefas', 3),
      chamar('GET', '/turmas/7/tarefas/opcoes', 3),
      chamar('POST', '/turmas/7/tarefas', 3, {
        tipo: 'jogo',
        game_key: 'quiz-relampago',
        prazo,
      }),
      chamar('PUT', '/turmas/7/tarefas/4', 3, { prazo }),
      chamar('POST', '/turmas/7/tarefas/4/cancelar', 3),
      chamar('GET', '/turmas/7/tarefas/4/acompanhamento', 3),
    ]);
    expect(respostas.map((r) => r.statusCode)).toEqual([
      403, 403, 403, 403, 403, 403,
    ]);
    expect(Object.values(service).every((fn) => !fn.mock.calls.length)).toBe(
      true,
    );
  });

  it('minhas-tarefas é só do aluno e não recebe id pela URL', async () => {
    expect((await chamar('GET', '/minhas-tarefas', 3)).statusCode).toBe(200);
    expect(minhas.listar).toHaveBeenCalledWith(3);
    for (const usuario of [1, 5, 9])
      expect((await chamar('GET', '/minhas-tarefas', usuario)).statusCode).toBe(
        403,
      );
  });

  it('turma de outro professor ou escola responde 404 genérico do serviço', async () => {
    service.acompanhamento.mockRejectedValueOnce(
      new NotFoundException('Turma não encontrada'),
    );
    const resposta = await chamar(
      'GET',
      '/turmas/99/tarefas/4/acompanhamento',
      5,
    );
    expect(resposta.statusCode).toBe(404);
    expect(resposta.json()).toMatchObject({ message: 'Turma não encontrada' });
  });

  it('cria com corpo validado, texto aparado e campos extras descartados', async () => {
    const resposta = await chamar('POST', '/turmas/7/tarefas', 5, {
      tipo: 'aula',
      aula_id: 12,
      titulo: '  Leitura  ',
      instrucao: ' Leiam até o fim. ',
      prazo,
      turma_id: 99,
      criada_por: 1,
      status: 'cancelada',
    });
    expect(resposta.statusCode).toBe(201);
    expect(service.criar).toHaveBeenCalledWith(5, 7, {
      tipo: 'aula',
      aula_id: 12,
      titulo: 'Leitura',
      instrucao: 'Leiam até o fim.',
      prazo,
    });
  });

  it('recusa corpo inválido (400)', async () => {
    const invalidos = [
      { tipo: 'prova', prazo },
      { tipo: 'aula', prazo },
      { tipo: 'aula', aula_id: 0, prazo },
      { tipo: 'aula', aula_id: '12; drop', prazo },
      { tipo: 'jogo', prazo },
      { tipo: 'jogo', game_key: '../../etc', prazo },
      { tipo: 'jogo', game_key: 'quiz-relampago' },
      { tipo: 'jogo', game_key: 'quiz-relampago', prazo: '2026-12-20T18:00' },
      { tipo: 'jogo', game_key: 'quiz-relampago', prazo: 'amanhã' },
      {
        tipo: 'jogo',
        game_key: 'quiz-relampago',
        prazo,
        instrucao: 'x'.repeat(281),
      },
      {
        tipo: 'jogo',
        game_key: 'quiz-relampago',
        prazo,
        titulo: 'x'.repeat(121),
      },
      { tipo: 'jogo', game_key: 'quiz-relampago', prazo, instrucao: 42 },
      {
        tipo: 'jogo',
        game_key: 'quiz-relampago',
        prazo,
        comeca_em: '2026-12-01',
      },
    ];
    for (const corpo of invalidos)
      expect(
        (await chamar('POST', '/turmas/7/tarefas', 5, corpo)).statusCode,
      ).toBe(400);
    expect(service.criar).not.toHaveBeenCalled();
  });

  it('instrução com 280 caracteres passa', async () => {
    const resposta = await chamar('POST', '/turmas/7/tarefas', 5, {
      tipo: 'jogo',
      game_key: 'quiz-relampago',
      prazo,
      instrucao: 'x'.repeat(280),
    });
    expect(resposta.statusCode).toBe(201);
  });

  it('edita só prazo e instrução; ids inválidos na URL dão 400', async () => {
    expect(
      (await chamar('PUT', '/turmas/7/tarefas/4', 5, { prazo, titulo: 'Novo' }))
        .statusCode,
    ).toBe(200);
    expect(service.editar).toHaveBeenCalledWith(5, 7, 4, { prazo });
    expect(
      (
        await chamar('PUT', '/turmas/7/tarefas/4', 5, {
          instrucao: 'x'.repeat(281),
        })
      ).statusCode,
    ).toBe(400);
    expect((await chamar('GET', '/turmas/abc/tarefas', 5)).statusCode).toBe(
      400,
    );
    expect(
      (await chamar('GET', '/turmas/7/tarefas/x/acompanhamento', 5)).statusCode,
    ).toBe(400);
  });

  it('filtro de situação só aceita os valores conhecidos', async () => {
    expect(
      (await chamar('GET', '/turmas/7/tarefas?situacao=encerradas&page=2', 5))
        .statusCode,
    ).toBe(200);
    expect(service.listar).toHaveBeenCalledWith(5, 7, {
      situacao: 'encerradas',
      page: 2,
    });
    expect(
      (await chamar('GET', '/turmas/7/tarefas?situacao=todas', 5)).statusCode,
    ).toBe(400);
  });
});
