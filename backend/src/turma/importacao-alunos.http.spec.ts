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
import { Role } from '../auth/roles.enum';
import { RolesGuard } from '../auth/roles.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import { ImportacaoAlunosController } from './importacao-alunos.controller';
import { ImportacaoAlunosService } from './importacao-alunos.service';

const identidades = new Map([
  [1, { userId: 1, role: Role.ADMIN, empresa_id: 10 }],
  [5, { userId: 5, role: Role.TEACHER, empresa_id: 10 }],
  [6, { userId: 6, role: Role.USER, empresa_id: 10 }],
  [9, { userId: 9, role: Role.PLATFORM_ADMIN, empresa_id: null }],
]);

describe('HTTP — importação de alunos por planilha', () => {
  let app: NestFastifyApplication;
  const service = {
    previa: jest.fn().mockResolvedValue({ validas: 1 }),
    confirmar: jest.fn().mockResolvedValue({ criados: 1 }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [ImportacaoAlunosController],
      providers: [
        { provide: ImportacaoAlunosService, useValue: service },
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
  const base = '/turmas/3/importacao-alunos';
  const assinatura = 'a'.repeat(64);

  it('prévia e confirmação passam o ator da sessão e a turma da rota', async () => {
    const previa = await chamar('POST', `${base}/previa`, 1, {
      arquivo: 'nome\nAna Souza',
      empresa_id: 20,
    });
    expect(previa.statusCode).toBe(200);
    expect(service.previa).toHaveBeenCalledWith(1, 3, 'nome\nAna Souza');
    const confirmacao = await chamar('POST', base, 5, {
      arquivo: 'nome\nAna Souza',
      assinatura,
    });
    expect(confirmacao.statusCode).toBe(201);
    expect(service.confirmar).toHaveBeenCalledWith(
      5,
      3,
      'nome\nAna Souza',
      assinatura,
    );
  });

  it('aluno recebe 403 e nem chega ao serviço', async () => {
    expect(
      (await chamar('POST', `${base}/previa`, 6, { arquivo: 'nome\nAna' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await chamar('POST', base, 6, { arquivo: 'nome\nAna', assinatura }))
        .statusCode,
    ).toBe(403);
    expect((await chamar('GET', `${base}/modelo`, 6)).statusCode).toBe(403);
    expect(service.previa).not.toHaveBeenCalled();
    expect(service.confirmar).not.toHaveBeenCalled();
  });

  it('turma fora do escopo vira 404 pelo serviço', async () => {
    service.previa.mockRejectedValueOnce(
      new NotFoundException('Turma não encontrada'),
    );
    const resposta = await chamar('POST', `${base}/previa`, 9, {
      arquivo: 'nome\nAna',
    });
    expect(resposta.statusCode).toBe(404);
  });

  it('recusa arquivo acima de 200 KB, corpo sem arquivo e confirmação sem prévia', async () => {
    const grande = `nome\n${'Ana Souza\n'.repeat(21000)}`;
    const respostas = await Promise.all([
      chamar('POST', `${base}/previa`, 1, { arquivo: grande }),
      chamar('POST', `${base}/previa`, 1, {}),
      chamar('POST', `${base}/previa`, 1, { arquivo: 123 }),
      chamar('POST', base, 1, { arquivo: 'nome\nAna' }),
      chamar('POST', base, 1, { arquivo: 'nome\nAna', assinatura: 'x' }),
      chamar('POST', `${base.replace('3', 'abc')}/previa`, 1, {
        arquivo: 'nome\nAna',
      }),
    ]);
    expect(respostas.map((r) => r.statusCode)).toEqual([
      400, 400, 400, 400, 400, 400,
    ]);
    expect(respostas[0].json<{ message: string[] }>().message).toEqual([
      'O arquivo passa de 200 KB. Divida a planilha em partes menores.',
    ]);
    expect(service.previa).not.toHaveBeenCalled();
    expect(service.confirmar).not.toHaveBeenCalled();
  });

  it('modelo sai como CSV com BOM, sem cache e só com o cabeçalho', async () => {
    const resposta = await chamar('GET', `${base}/modelo`, 5);
    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['content-type']).toContain('text/csv');
    expect(resposta.headers['content-disposition']).toBe(
      'attachment; filename="modelo-importacao-alunos.csv"',
    );
    expect(resposta.headers['cache-control']).toBe('no-store');
    expect(resposta.body).toBe(
      '\uFEFFnome;apelido;data_nascimento;email_responsavel\r\n',
    );
  });
});
