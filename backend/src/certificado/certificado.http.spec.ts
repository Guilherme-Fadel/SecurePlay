import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../auth/roles.enum';
import { RolesGuard } from '../auth/roles.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { NotFoundException } from '@nestjs/common';
import { TURMA_NAO_ENCONTRADA } from '../turma/turma-acesso.service';
import {
  CertificadoGestaoController,
  CertificadoPublicoController,
  MeusCertificadosController,
} from './certificado.controller';
import { CertificadoService } from './certificado.service';
import { bancoFalso, repositorio } from './certificado-banco.fake-spec';

const identidades = new Map([
  [1, { userId: 1, role: Role.PLATFORM_ADMIN }],
  [2, { userId: 2, role: Role.ADMIN }],
  [5, { userId: 5, role: Role.TEACHER }],
  [6, { userId: 6, role: Role.TEACHER }],
  [7, { userId: 7, role: Role.USER }],
  [8, { userId: 8, role: Role.USER }],
]);

const atores = new Map([
  [1, { id: 1, role: Role.PLATFORM_ADMIN, empresa_id: null }],
  [2, { id: 2, role: Role.ADMIN, empresa_id: 3 }],
  [5, { id: 5, role: Role.TEACHER, empresa_id: 3 }],
  [6, { id: 6, role: Role.TEACHER, empresa_id: 3 }],
]);

const CERTIFICADO = {
  id: 5,
  usuario_id: 7,
  modulo_id: 8,
  codigo: 'SP-ABCDE-23456',
  nome_aluno: 'Ana Clara Souza',
  turma_nome: '7º A',
  escola_nome: 'Escola Horizonte',
  modulo_titulo: 'Privacidade',
  concluido_em: new Date('2026-11-20T13:00:00Z'),
  emitido_em: new Date('2026-11-20T13:00:01Z'),
  revogado_em: null,
};

/** Serviço real sobre o banco em memória: a regra de escopo é a do código de produção. */
function servicoReal() {
  const tabelas = {
    Certificado: repositorio([{ ...CERTIFICADO }]),
    Usuario: repositorio([
      {
        id: 7,
        name: 'Ana Clara Souza',
        role: Role.USER,
        empresa_id: 3,
        active: true,
      },
      {
        id: 8,
        name: 'Bruno Lima',
        role: Role.USER,
        empresa_id: 3,
        active: true,
      },
    ]),
    TurmaAluno: repositorio([
      { usuario_id: 7, turma_id: 40 },
      { usuario_id: 8, turma_id: 41 },
    ]),
    Turma: repositorio([]),
    Empresa: repositorio([]),
  };
  const banco = bancoFalso(tabelas, () => []);
  const acesso = {
    carregarAtor: jest.fn((id: number) => Promise.resolve(atores.get(id))),
    // Professor 5 está na turma 40; professor 6, na 41.
    assertPodeEditarJornada: jest.fn((ator: { id: number }, turmaId: number) =>
      (ator.id === 5 && turmaId === 40) || (ator.id === 6 && turmaId === 41)
        ? Promise.resolve({ id: turmaId })
        : Promise.reject(new NotFoundException(TURMA_NAO_ENCONTRADA)),
    ),
  };
  return new CertificadoService(
    banco.dataSource as never,
    acesso as never,
    { registrar: jest.fn() } as never,
    { emit: jest.fn() } as never,
  );
}

describe('HTTP — certificados', () => {
  let app: NestFastifyApplication;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        MeusCertificadosController,
        CertificadoGestaoController,
        CertificadoPublicoController,
      ],
      providers: [
        { provide: CertificadoService, useValue: servicoReal() },
        {
          provide: APP_GUARD,
          useFactory: (reflector: Reflector) => ({
            canActivate(context: ExecutionContext) {
              const publica = reflector.getAllAndOverride<boolean>(
                IS_PUBLIC_KEY,
                [context.getHandler(), context.getClass()],
              );
              if (publica) return true;
              const request = context.switchToHttp().getRequest<{
                user?: unknown;
                headers: Record<string, string>;
              }>();
              request.user = identidades.get(
                Number(request.headers['x-fixture-user']),
              );
              return !!request.user;
            },
          }),
          inject: [Reflector],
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

  const chamar = (method: 'GET' | 'POST', url: string, usuario?: number) =>
    app.inject({
      method,
      url,
      headers: {
        origin: 'http://localhost:5173',
        ...(usuario ? { 'x-fixture-user': String(usuario) } : {}),
      },
    });

  it('aluno abre o próprio certificado e não abre o de outro aluno', async () => {
    const dono = await chamar('GET', '/meus-certificados/5', 7);
    expect(dono.statusCode).toBe(200);
    expect(dono.json()).toMatchObject({
      id: 5,
      nome_aluno: 'Ana Clara Souza',
      revogado: false,
    });

    const outro = await chamar('GET', '/meus-certificados/5', 8);
    expect(outro.statusCode).toBe(404);
    expect(outro.body).not.toContain('Ana Clara');
  });

  it('aluno não usa as rotas da gestão', async () => {
    expect((await chamar('GET', '/gestao/certificados/5', 7)).statusCode).toBe(
      403,
    );
    expect(
      (await chamar('GET', '/gestao/certificados/alunos/7', 7)).statusCode,
    ).toBe(403);
  });

  it('professor de outra turma recebe 404; o da turma abre', async () => {
    const outra = await chamar('GET', '/gestao/certificados/5', 6);
    expect(outra.statusCode).toBe(404);
    expect(outra.json<{ message: string }>().message).toBe(
      'Certificado não encontrado',
    );
    expect(outra.body).not.toContain('Ana Clara');
    expect(
      (await chamar('GET', '/gestao/certificados/alunos/7', 6)).statusCode,
    ).toBe(404);

    const daTurma = await chamar('GET', '/gestao/certificados/5', 5);
    expect(daTurma.statusCode).toBe(200);
    expect(daTurma.json<{ nome_aluno: string }>().nome_aluno).toBe(
      'Ana Clara Souza',
    );
    const lista = await chamar('GET', '/gestao/certificados/alunos/7', 5);
    expect(lista.statusCode).toBe(200);
    expect(lista.json()).toHaveLength(1);
  });

  it('só a plataforma revoga; a verificação passa a dizer revogado', async () => {
    expect(
      (await chamar('POST', '/gestao/certificados/5/revogar', 2)).statusCode,
    ).toBe(403);
    expect(
      (await chamar('POST', '/gestao/certificados/5/revogar', 5)).statusCode,
    ).toBe(403);
    const revogar = await chamar('POST', '/gestao/certificados/5/revogar', 1);
    expect(revogar.statusCode).toBe(201);
    expect(revogar.json<{ revogado: boolean }>().revogado).toBe(true);

    const verificacao = await chamar(
      'GET',
      '/certificados/verificar/SP-ABCDE-23456',
    );
    expect(verificacao.json<{ situacao: string }>().situacao).toBe('revogado');
  });

  it('verificação pública sem login mostra só as iniciais', async () => {
    const resposta = await chamar(
      'GET',
      '/certificados/verificar/SP-ABCDE-23456',
    );
    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toEqual({
      codigo: 'SP-ABCDE-23456',
      situacao: 'valido',
      modulo: 'Privacidade',
      escola: 'Escola Horizonte',
      concluido_em: '2026-11-20',
      iniciais: 'A. C. S.',
    });
    expect(resposta.body).not.toContain('Ana');
    expect(resposta.body).not.toContain('Souza');
    expect(resposta.body).not.toContain('7º A');
  });

  it('código inválido ou inexistente: 404 com a mesma mensagem', async () => {
    const inexistente = await chamar(
      'GET',
      '/certificados/verificar/SP-ZZZZZ-ZZZZZ',
    );
    const invalido = await chamar('GET', '/certificados/verificar/xyz');
    expect(inexistente.statusCode).toBe(404);
    expect(invalido.statusCode).toBe(404);
    expect(inexistente.json<{ message: string }>().message).toBe(
      invalido.json<{ message: string }>().message,
    );
  });

  it('rotas do aluno exigem login', async () => {
    expect((await chamar('GET', '/meus-certificados')).statusCode).toBe(403);
  });
});
