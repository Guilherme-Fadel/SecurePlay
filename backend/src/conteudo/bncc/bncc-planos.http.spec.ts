import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../../auth/roles.enum';
import { RolesGuard } from '../../auth/roles.guard';
import { CsrfGuard } from '../../auth/csrf.guard';
import { AdminBnccController } from './admin-bncc.controller';
import { BnccTurmaController } from './bncc-turma.controller';
import { BnccService } from './bncc.service';
import { BnccTurmaService } from './bncc-turma.service';
import { AdminPlanoAulaController } from '../plano-aula/admin-plano-aula.controller';
import { PlanoAulaTurmaController } from '../plano-aula/plano-aula-turma.controller';
import { PlanoAulaService } from '../plano-aula/plano-aula.service';
import { PlanoAulaTurmaService } from '../plano-aula/plano-aula-turma.service';

const PLATAFORMA = 1;
const SUPORTE = 2;
const ALUNO = 3;
const DIRECAO = 4;
const PROFESSOR = 5;
const COORDENACAO = 6;

const identidades = new Map([
  [PLATAFORMA, { userId: PLATAFORMA, role: Role.PLATFORM_ADMIN }],
  [SUPORTE, { userId: SUPORTE, role: Role.SUPPORT }],
  [ALUNO, { userId: ALUNO, role: Role.USER }],
  [DIRECAO, { userId: DIRECAO, role: Role.ADMIN }],
  [PROFESSOR, { userId: PROFESSOR, role: Role.TEACHER }],
  [COORDENACAO, { userId: COORDENACAO, role: Role.COORDINATOR }],
]);

describe('HTTP — BNCC e planos de aula', () => {
  let app: NestFastifyApplication;
  const bncc = {
    listar: jest.fn().mockResolvedValue({ items: [] }),
    criar: jest.fn().mockResolvedValue({ id: 9 }),
    atualizar: jest.fn().mockResolvedValue({ id: 9 }),
  };
  const bnccTurma = {
    daTurma: jest.fn().mockResolvedValue({ turma: { id: 7 }, habilidades: [] }),
    catalogo: jest.fn().mockResolvedValue({ items: [], total: 0 }),
  };
  const planos = {
    obter: jest.fn().mockResolvedValue({}),
    salvarRascunho: jest.fn().mockResolvedValue({ revisao: 2 }),
    descartarRascunho: jest.fn().mockResolvedValue(undefined),
    publicar: jest.fn().mockResolvedValue({ numero: 1 }),
    presignMaterial: jest.fn().mockResolvedValue({}),
  };
  const planosTurma = {
    planosDaTurma: jest.fn().mockResolvedValue([]),
    planoDaTurma: jest.fn().mockResolvedValue({ roteiro: [] }),
    edicao: jest.fn().mockResolvedValue({ revisao: 0 }),
    salvar: jest.fn().mockResolvedValue({ revisao: 1 }),
    restaurar: jest.fn().mockResolvedValue(undefined),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        AdminBnccController,
        BnccTurmaController,
        AdminPlanoAulaController,
        PlanoAulaTurmaController,
      ],
      providers: [
        { provide: BnccService, useValue: bncc },
        { provide: BnccTurmaService, useValue: bnccTurma },
        { provide: PlanoAulaService, useValue: planos },
        { provide: PlanoAulaTurmaService, useValue: planosTurma },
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

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  const chamar = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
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

  describe('catálogo da BNCC no console', () => {
    const url = '/platform/admin/conteudo/bncc';

    it('só o administrador da plataforma lista, cria e edita', async () => {
      for (const usuario of [SUPORTE, ALUNO, DIRECAO, PROFESSOR, COORDENACAO]) {
        expect((await chamar('GET', url, usuario)).statusCode).toBe(403);
        expect(
          (
            await chamar('POST', url, usuario, {
              codigo: 'EF01',
              descricao: 'x',
            })
          ).statusCode,
        ).toBe(403);
        expect(
          (await chamar('PATCH', `${url}/9`, usuario, { ativo: false }))
            .statusCode,
        ).toBe(403);
      }
      expect(bncc.listar).not.toHaveBeenCalled();
      expect(bncc.criar).not.toHaveBeenCalled();
      expect(bncc.atualizar).not.toHaveBeenCalled();

      expect(
        (
          await chamar(
            'GET',
            `${url}?busca=cg&situacao=todas&page=2`,
            PLATAFORMA,
          )
        ).statusCode,
      ).toBe(200);
      expect(bncc.listar).toHaveBeenCalledWith({
        busca: 'cg',
        situacao: 'todas',
        page: 2,
      });
      expect(
        (
          await chamar('POST', url, PLATAFORMA, {
            codigo: 'EF15LP01',
            descricao: 'Ler',
            ano_inicial: 1,
            ano_final: 5,
          })
        ).statusCode,
      ).toBe(201);
      expect(bncc.criar).toHaveBeenCalledWith(PLATAFORMA, {
        codigo: 'EF15LP01',
        descricao: 'Ler',
        ano_inicial: 1,
        ano_final: 5,
      });
      expect(
        (await chamar('PATCH', `${url}/9`, PLATAFORMA, { ano_final: null }))
          .statusCode,
      ).toBe(200);
      expect(bncc.atualizar).toHaveBeenCalledWith(PLATAFORMA, 9, {
        ano_final: null,
      });
    });

    it('recusa ano fora de 1 a 9, situação desconhecida e campos extras', async () => {
      expect(
        (
          await chamar('POST', url, PLATAFORMA, {
            codigo: 'A',
            ano_inicial: 10,
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (await chamar('GET', `${url}?situacao=apagadas`, PLATAFORMA))
          .statusCode,
      ).toBe(400);
      await chamar('PATCH', `${url}/9`, PLATAFORMA, {
        ativo: true,
        id: 99,
      });
      expect(bncc.atualizar).toHaveBeenCalledWith(PLATAFORMA, 9, {
        ativo: true,
      });
    });
  });

  describe('seção BNCC da turma', () => {
    it('gestão no escopo (pelo serviço) e suporte leem; aluno recebe 403', async () => {
      expect((await chamar('GET', '/turmas/7/bncc', ALUNO)).statusCode).toBe(
        403,
      );
      expect(bnccTurma.daTurma).not.toHaveBeenCalled();
      for (const usuario of [
        PROFESSOR,
        COORDENACAO,
        DIRECAO,
        PLATAFORMA,
        SUPORTE,
      ]) {
        expect(
          (await chamar('GET', '/turmas/7/bncc', usuario)).statusCode,
        ).toBe(200);
        expect(bnccTurma.daTurma).toHaveBeenLastCalledWith(usuario, 7);
      }
    });
  });

  describe('plano de aula no console', () => {
    const base = '/platform/admin/conteudo/modulos/4/plano-aula';

    it('só o administrador da plataforma; suporte não escreve', async () => {
      for (const usuario of [SUPORTE, PROFESSOR, DIRECAO, ALUNO]) {
        expect((await chamar('GET', base, usuario)).statusCode).toBe(403);
        expect(
          (
            await chamar('PUT', `${base}/rascunho`, usuario, {
              revisao: 0,
              documento: {},
            })
          ).statusCode,
        ).toBe(403);
        expect(
          (await chamar('POST', `${base}/publicar`, usuario, { revisao: 1 }))
            .statusCode,
        ).toBe(403);
      }
      expect(planos.salvarRascunho).not.toHaveBeenCalled();
      expect(planos.publicar).not.toHaveBeenCalled();

      expect((await chamar('GET', base, PLATAFORMA)).statusCode).toBe(200);
      expect(planos.obter).toHaveBeenCalledWith(4);
      expect(
        (
          await chamar('PUT', `${base}/rascunho`, PLATAFORMA, {
            revisao: 0,
            documento: { schema: 1 },
          })
        ).statusCode,
      ).toBe(200);
      expect(planos.salvarRascunho).toHaveBeenCalledWith(PLATAFORMA, 4, {
        revisao: 0,
        documento: { schema: 1 },
      });
      expect(
        (await chamar('POST', `${base}/publicar`, PLATAFORMA, { revisao: 2 }))
          .statusCode,
      ).toBe(201);
      expect(
        (await chamar('DELETE', `${base}/rascunho`, PLATAFORMA)).statusCode,
      ).toBe(204);
    });

    it('material só PDF ou imagem; revisão obrigatória', async () => {
      expect(
        (
          await chamar('POST', `${base}/material`, PLATAFORMA, {
            contentType: 'text/html',
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await chamar('POST', `${base}/material`, PLATAFORMA, {
            contentType: 'application/pdf',
          })
        ).statusCode,
      ).toBe(201);
      expect(planos.presignMaterial).toHaveBeenCalledWith(4, 'application/pdf');
      expect(
        (await chamar('PUT', `${base}/rascunho`, PLATAFORMA, { documento: {} }))
          .statusCode,
      ).toBe(400);
    });
  });

  describe('plano de aula na turma', () => {
    it('aluno 403; professor, coordenação, direção, plataforma e suporte leem', async () => {
      expect(
        (await chamar('GET', '/turmas/7/planos-aula', ALUNO)).statusCode,
      ).toBe(403);
      expect(
        (await chamar('GET', '/turmas/7/planos-aula/4', ALUNO)).statusCode,
      ).toBe(403);
      expect(planosTurma.planoDaTurma).not.toHaveBeenCalled();
      for (const usuario of [
        PROFESSOR,
        COORDENACAO,
        DIRECAO,
        PLATAFORMA,
        SUPORTE,
      ]) {
        expect(
          (await chamar('GET', '/turmas/7/planos-aula/4', usuario)).statusCode,
        ).toBe(200);
        expect(planosTurma.planoDaTurma).toHaveBeenLastCalledWith(
          usuario,
          7,
          4,
        );
      }
      expect(
        (await chamar('GET', '/turmas/7/planos-aula', PROFESSOR)).statusCode,
      ).toBe(200);
      expect(planosTurma.planosDaTurma).toHaveBeenCalledWith(PROFESSOR, 7);
    });

    it('adaptar para a turma: professor, coordenação, direção e plataforma; suporte e aluno 403', async () => {
      const corpo = { revisao: 0, documento: { schema: 1 } };
      for (const usuario of [SUPORTE, ALUNO]) {
        expect(
          (await chamar('PUT', '/turmas/7/planos-aula/4', usuario, corpo))
            .statusCode,
        ).toBe(403);
        expect(
          (await chamar('DELETE', '/turmas/7/planos-aula/4', usuario))
            .statusCode,
        ).toBe(403);
        expect(
          (await chamar('GET', '/turmas/7/planos-aula/4/edicao', usuario))
            .statusCode,
        ).toBe(403);
        expect(
          (await chamar('GET', '/turmas/7/bncc/catalogo', usuario)).statusCode,
        ).toBe(403);
      }
      expect(planosTurma.salvar).not.toHaveBeenCalled();
      expect(planosTurma.restaurar).not.toHaveBeenCalled();
      expect(bnccTurma.catalogo).not.toHaveBeenCalled();
      for (const usuario of [PROFESSOR, COORDENACAO, DIRECAO, PLATAFORMA]) {
        expect(
          (await chamar('PUT', '/turmas/7/planos-aula/4', usuario, corpo))
            .statusCode,
        ).toBe(200);
        expect(planosTurma.salvar).toHaveBeenLastCalledWith(
          usuario,
          7,
          4,
          expect.objectContaining({ revisao: 0 }),
        );
        expect(
          (await chamar('DELETE', '/turmas/7/planos-aula/4', usuario))
            .statusCode,
        ).toBe(204);
        expect(
          (await chamar('GET', '/turmas/7/planos-aula/4/edicao', usuario))
            .statusCode,
        ).toBe(200);
        expect(
          (await chamar('GET', '/turmas/7/bncc/catalogo?busca=CG', usuario))
            .statusCode,
        ).toBe(200);
      }
      expect(
        (
          await chamar('PUT', '/turmas/7/planos-aula/4', PROFESSOR, {
            documento: {},
          })
        ).statusCode,
      ).toBe(400);
    });
  });
});
