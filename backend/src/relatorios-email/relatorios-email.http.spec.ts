import { ExecutionContext, ValidationPipe } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../auth/roles.enum';
import { RolesGuard } from '../auth/roles.guard';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { RelatoriosEmailController } from './relatorios-email.controller';
import { RelatoriosEmailPreferenciasService } from './relatorios-email-preferencias.service';
import { bancoDosRelatorios, emailFalso } from './relatorios-email.fake-spec';
import { novaPreferencia, tokenDescadastro } from './relatorios-email-regras';

const identidades = new Map([
  [1, { userId: 1, role: Role.PLATFORM_ADMIN }],
  [2, { userId: 2, role: Role.ADMIN }],
  [5, { userId: 5, role: Role.TEACHER }],
  [6, { userId: 6, role: Role.TEACHER }],
  [7, { userId: 7, role: Role.USER }],
]);

describe('HTTP — relatórios por e-mail', () => {
  let app: NestFastifyApplication;
  let banco: ReturnType<typeof bancoDosRelatorios>;

  beforeEach(async () => {
    banco = bancoDosRelatorios([]);
    const preferencias = new RelatoriosEmailPreferenciasService(
      banco.dataSource as never,
      emailFalso() as never,
    );
    const module = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'short', ttl: 1000, limit: 100 }]),
      ],
      controllers: [RelatoriosEmailController],
      providers: [
        { provide: RelatoriosEmailPreferenciasService, useValue: preferencias },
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
    method: 'GET' | 'PUT' | 'POST',
    url: string,
    usuario?: number,
    payload?: unknown,
  ) =>
    app.inject({
      method,
      url,
      headers: usuario ? { 'x-fixture-user': String(usuario) } : {},
      ...(payload === undefined ? {} : { payload: payload as object }),
    });

  it('professor e admin leem a própria preferência, ligada por padrão', async () => {
    const professor = await pedir('GET', '/relatorios-email/preferencia', 5);
    expect(professor.statusCode).toBe(200);
    expect(professor.json()).toEqual({
      tipo: 'semanal_professor',
      ativo: true,
    });
    expect(professor.headers['cache-control']).toBe('private, no-store');
    const admin = await pedir('GET', '/relatorios-email/preferencia', 2);
    expect(admin.json()).toEqual({ tipo: 'mensal_escola', ativo: true });
  });

  it('aluno e plataforma não têm a rota; sem sessão, 403', async () => {
    expect(
      (await pedir('GET', '/relatorios-email/preferencia', 7)).statusCode,
    ).toBe(403);
    expect(
      (await pedir('PUT', '/relatorios-email/preferencia', 1, { ativo: false }))
        .statusCode,
    ).toBe(403);
    expect(
      (await pedir('GET', '/relatorios-email/preferencia')).statusCode,
    ).toBe(403);
  });

  it('cada pessoa só muda a própria linha: id da sessão, tipo do papel', async () => {
    const r = await pedir('PUT', '/relatorios-email/preferencia', 5, {
      ativo: false,
      usuario_id: 6,
      tipo: 'mensal_escola',
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ tipo: 'semanal_professor', ativo: false });
    const linhas = banco.tabelas.RelatorioEmailPreferencia.linhas;
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      usuario_id: 5,
      tipo: 'semanal_professor',
      ativo: false,
    });
    expect(linhas[0].desligado_em).toBeInstanceOf(Date);
    // O outro professor continua ligado.
    expect(
      (await pedir('GET', '/relatorios-email/preferencia', 6)).json(),
    ).toEqual({ tipo: 'semanal_professor', ativo: true });

    const religa = await pedir('PUT', '/relatorios-email/preferencia', 5, {
      ativo: true,
    });
    expect(religa.json()).toEqual({ tipo: 'semanal_professor', ativo: true });
    expect(linhas[0]).toMatchObject({ ativo: true, desligado_em: null });
  });

  it('valida o corpo: `ativo` precisa ser booleano', async () => {
    expect(
      (await pedir('PUT', '/relatorios-email/preferencia', 2, { ativo: 'sim' }))
        .statusCode,
    ).toBe(400);
    expect(
      (await pedir('PUT', '/relatorios-email/preferencia', 2, {})).statusCode,
    ).toBe(400);
  });

  it('descadastro público por token: desliga, repete sem erro, e token ruim dá 404/400', async () => {
    const linha = novaPreferencia(2, 'mensal_escola');
    banco.tabelas.RelatorioEmailPreferencia.linhas.push({ ...linha });
    const token = tokenDescadastro(linha.descadastro_chave);

    const r = await pedir('POST', '/relatorios-email/descadastrar', undefined, {
      token,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ sucesso: true, tipo: 'mensal_escola' });
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(banco.tabelas.RelatorioEmailPreferencia.linhas[0]).toMatchObject({
      ativo: false,
    });
    expect(
      (
        await pedir('POST', '/relatorios-email/descadastrar', undefined, {
          token,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await pedir('GET', '/relatorios-email/preferencia', 2)).json(),
    ).toEqual({ tipo: 'mensal_escola', ativo: false });

    const outro = 'A'.repeat(43);
    expect(
      (
        await pedir('POST', '/relatorios-email/descadastrar', undefined, {
          token: outro,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await pedir('POST', '/relatorios-email/descadastrar', undefined, {
          token: 'curto',
        })
      ).statusCode,
    ).toBe(400);
  });
});
