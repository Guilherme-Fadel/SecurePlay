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
import {
  PlanosController,
  PlanosDaTurmaController,
} from '../plano-aula/planos.controller';
import { PlanosService } from '../plano-aula/planos.service';
import { PlanosVinculosService } from '../plano-aula/planos-vinculos.service';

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
  };
  const planos = {
    listar: jest.fn().mockResolvedValue({ items: [] }),
    catalogo: jest.fn().mockResolvedValue([]),
    catalogoBncc: jest.fn().mockResolvedValue({ items: [] }),
    presignMaterial: jest.fn().mockResolvedValue({}),
    criar: jest.fn().mockResolvedValue({ id: 3, revisao: 1 }),
    obter: jest.fn().mockResolvedValue({}),
    atualizar: jest.fn().mockResolvedValue({ revisao: 3 }),
    excluir: jest.fn().mockResolvedValue(undefined),
    duplicar: jest.fn().mockResolvedValue({ id: 4 }),
  };
  const vinculos = {
    turmasDoPlano: jest.fn().mockResolvedValue({ turmas: [] }),
    vincular: jest.fn().mockResolvedValue({ vinculadas: 2 }),
    planosDaTurma: jest.fn().mockResolvedValue({ planos: [] }),
    planoNaTurma: jest.fn().mockResolvedValue({ roteiro: [] }),
    desvincular: jest.fn().mockResolvedValue(undefined),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        AdminBnccController,
        BnccTurmaController,
        PlanosController,
        PlanosDaTurmaController,
      ],
      providers: [
        { provide: BnccService, useValue: bncc },
        { provide: BnccTurmaService, useValue: bnccTurma },
        { provide: PlanosService, useValue: planos },
        { provide: PlanosVinculosService, useValue: vinculos },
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

  describe('biblioteca de planos', () => {
    const corpo = {
      tipo: 'aula',
      modulo_id: 4,
      aula_id: 12,
      titulo: 'Senhas fortes',
      documento: {},
    };

    it('professor, coordenação e direção; plataforma, suporte e aluno = 403', async () => {
      for (const usuario of [PLATAFORMA, SUPORTE, ALUNO]) {
        expect((await chamar('GET', '/planos', usuario)).statusCode).toBe(403);
        expect(
          (await chamar('POST', '/planos', usuario, corpo)).statusCode,
        ).toBe(403);
        expect((await chamar('GET', '/planos/3', usuario)).statusCode).toBe(
          403,
        );
        expect(
          (await chamar('PUT', '/planos/3/turmas', usuario, { turmaIds: [] }))
            .statusCode,
        ).toBe(403);
      }
      expect(planos.listar).not.toHaveBeenCalled();
      expect(planos.criar).not.toHaveBeenCalled();
      expect(vinculos.vincular).not.toHaveBeenCalled();
      for (const usuario of [PROFESSOR, COORDENACAO, DIRECAO]) {
        expect(
          (await chamar('GET', '/planos?tipo=aula&de=escola', usuario))
            .statusCode,
        ).toBe(200);
        expect(planos.listar).toHaveBeenLastCalledWith(usuario, {
          tipo: 'aula',
          de: 'escola',
        });
        expect(
          (await chamar('POST', '/planos', usuario, corpo)).statusCode,
        ).toBe(201);
        expect(planos.criar).toHaveBeenLastCalledWith(usuario, corpo);
      }
    });

    it('rotas de um plano chegam ao serviço com o id', async () => {
      const salvar = { revisao: 2, titulo: 'Senhas', documento: {} };
      expect(
        (await chamar('PUT', '/planos/3', PROFESSOR, salvar)).statusCode,
      ).toBe(200);
      expect(planos.atualizar).toHaveBeenCalledWith(PROFESSOR, 3, salvar);
      expect((await chamar('DELETE', '/planos/3', PROFESSOR)).statusCode).toBe(
        204,
      );
      expect(planos.excluir).toHaveBeenCalledWith(PROFESSOR, 3);
      expect(
        (await chamar('POST', '/planos/3/duplicar', COORDENACAO)).statusCode,
      ).toBe(201);
      expect(planos.duplicar).toHaveBeenCalledWith(COORDENACAO, 3);
      expect(
        (
          await chamar('PUT', '/planos/3/turmas', PROFESSOR, {
            turmaIds: [7, 8],
            substituir: true,
          })
        ).statusCode,
      ).toBe(200);
      expect(vinculos.vincular).toHaveBeenCalledWith(PROFESSOR, 3, {
        turmaIds: [7, 8],
        substituir: true,
      });
      expect(
        (await chamar('GET', '/planos/bncc?busca=CG', PROFESSOR)).statusCode,
      ).toBe(200);
      expect(planos.catalogoBncc).toHaveBeenCalledWith(PROFESSOR, {
        busca: 'CG',
      });
    });

    it('corpo inválido = 400 antes do serviço', async () => {
      expect(
        (await chamar('POST', '/planos', PROFESSOR, { ...corpo, tipo: 'x' }))
          .statusCode,
      ).toBe(400);
      expect(
        (
          await chamar('POST', '/planos', PROFESSOR, {
            ...corpo,
            titulo: 'x'.repeat(121),
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await chamar('PUT', '/planos/3/turmas', PROFESSOR, {
            turmaIds: ['a'],
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await chamar('POST', '/planos/materiais', PROFESSOR, {
            contentType: 'text/html',
          })
        ).statusCode,
      ).toBe(400);
      expect(planos.criar).not.toHaveBeenCalled();
      expect(planos.presignMaterial).not.toHaveBeenCalled();
      expect(vinculos.vincular).not.toHaveBeenCalled();
    });
  });

  describe('planos na turma', () => {
    it('quem vê a turma lê; aluno = 403', async () => {
      expect((await chamar('GET', '/turmas/7/planos', ALUNO)).statusCode).toBe(
        403,
      );
      expect(
        (await chamar('GET', '/turmas/7/planos/3', ALUNO)).statusCode,
      ).toBe(403);
      expect(vinculos.planosDaTurma).not.toHaveBeenCalled();
      for (const usuario of [
        PROFESSOR,
        COORDENACAO,
        DIRECAO,
        PLATAFORMA,
        SUPORTE,
      ]) {
        expect(
          (await chamar('GET', '/turmas/7/planos/3', usuario)).statusCode,
        ).toBe(200);
        expect(vinculos.planoNaTurma).toHaveBeenLastCalledWith(usuario, 7, 3);
      }
    });

    it('desvincular: quem edita o pedagógico; suporte e aluno = 403', async () => {
      for (const usuario of [SUPORTE, ALUNO])
        expect(
          (await chamar('DELETE', '/turmas/7/planos/3', usuario)).statusCode,
        ).toBe(403);
      expect(vinculos.desvincular).not.toHaveBeenCalled();
      for (const usuario of [PROFESSOR, COORDENACAO, DIRECAO, PLATAFORMA]) {
        expect(
          (await chamar('DELETE', '/turmas/7/planos/3', usuario)).statusCode,
        ).toBe(204);
        expect(vinculos.desvincular).toHaveBeenLastCalledWith(usuario, 7, 3);
      }
    });
  });
});
