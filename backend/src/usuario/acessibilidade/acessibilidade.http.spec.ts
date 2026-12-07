import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../../auth/roles.enum';
import { RolesGuard } from '../../auth/roles.guard';
import { AcessibilidadeController } from './acessibilidade.controller';
import { AcessibilidadeService } from './acessibilidade.service';

const identidades = new Map([
  [1, { userId: 1, role: Role.PLATFORM_ADMIN }],
  [2, { userId: 2, role: Role.ADMIN }],
  [5, { userId: 5, role: Role.TEACHER }],
  [7, { userId: 7, role: Role.USER }],
  [8, { userId: 8, role: Role.USER }],
]);

/** Repositório em memória com o findOne/upsert que o serviço usa. */
function bancoFalso() {
  const linhas = new Map<number, Record<string, unknown>>();
  const repo = {
    findOne: jest.fn(({ where }: { where: { usuario_id: number } }) =>
      Promise.resolve(linhas.get(where.usuario_id) ?? null),
    ),
    upsert: jest.fn(
      (valores: Record<string, unknown> & { usuario_id: number }) => {
        linhas.set(valores.usuario_id, {
          ...linhas.get(valores.usuario_id),
          ...valores,
        });
        return Promise.resolve({});
      },
    ),
  };
  return { linhas, repo, dataSource: { getRepository: () => repo } };
}

const completo = {
  texto: 1,
  alto_contraste: true,
  menos_animacoes: true,
  fonte_leitura: false,
  leitura_voz: true,
};

describe('HTTP — preferências de acessibilidade', () => {
  let app: NestFastifyApplication;
  let banco: ReturnType<typeof bancoFalso>;

  beforeEach(async () => {
    banco = bancoFalso();
    const module = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'short', ttl: 1000, limit: 100 }]),
      ],
      controllers: [AcessibilidadeController],
      providers: [
        {
          provide: AcessibilidadeService,
          useValue: new AcessibilidadeService(banco.dataSource as never),
        },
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
        { provide: APP_GUARD, useClass: ThrottlerGuard },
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

  const pedir = (
    method: 'GET' | 'PUT',
    usuario?: number,
    payload?: unknown,
    url = '/usuarios/me/acessibilidade',
  ) =>
    app.inject({
      method,
      url,
      headers: usuario ? { 'x-fixture-user': String(usuario) } : {},
      ...(payload === undefined ? {} : { payload: payload as object }),
    });

  it('sem linha, devolve o padrão sem cache', async () => {
    const r = await pedir('GET', 7);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      texto: 0,
      alto_contraste: false,
      menos_animacoes: false,
      fonte_leitura: false,
      leitura_voz: false,
    });
    expect(r.headers['cache-control']).toBe('private, no-store');
  });

  it('todos os papéis gravam a própria preferência; sem sessão, 403', async () => {
    for (const id of [1, 2, 5, 7]) {
      const r = await pedir('PUT', id, completo);
      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual(completo);
    }
    expect((await pedir('GET')).statusCode).toBe(403);
    expect((await pedir('PUT', undefined, completo)).statusCode).toBe(403);
  });

  it('só muda a própria conta: usuario_id no corpo é descartado', async () => {
    const r = await pedir('PUT', 7, { ...completo, usuario_id: 8 });
    expect(r.statusCode).toBe(200);
    expect([...banco.linhas.keys()]).toEqual([7]);
    expect(banco.linhas.get(7)).toMatchObject({ usuario_id: 7, texto: 1 });
    expect((await pedir('GET', 8)).json()).toMatchObject({
      texto: 0,
      alto_contraste: false,
    });
    expect((await pedir('GET', 7)).json()).toEqual(completo);
  });

  it('não existe rota com id de outra conta', async () => {
    expect(
      (await pedir('GET', 7, undefined, '/usuarios/8/acessibilidade'))
        .statusCode,
    ).toBe(404);
    expect(
      (await pedir('PUT', 7, completo, '/usuarios/8/acessibilidade'))
        .statusCode,
    ).toBe(404);
  });

  it('valida o corpo: tamanho 0 a 2 e booleanos em todas as opções', async () => {
    for (const ruim of [
      { ...completo, texto: 3 },
      { ...completo, texto: '1' },
      { ...completo, alto_contraste: 'sim' },
      { texto: 1 },
      {},
    ])
      expect((await pedir('PUT', 7, ruim)).statusCode).toBe(400);
    expect(banco.linhas.size).toBe(0);
  });
});
