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
import { CsrfGuard } from '../auth/csrf.guard';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import {
  ResponsaveisGestaoController,
  ResponsaveisPublicoController,
} from './responsaveis.controller';
import { ResponsaveisService } from './responsaveis.service';
import { ResponsaveisPublicoService } from './responsaveis-publico.service';
import { montarGestao } from './responsaveis-gestao.fake-spec';
import { bancoFalso } from './responsaveis-banco.fake-spec';
import { gerarToken, hashToken } from './responsaveis-regras';

jest.mock('./responsaveis-dados', () => ({
  carregarAluno: jest.fn((_m: unknown, id: number) =>
    Promise.resolve({
      id,
      primeiro_nome: 'Ana',
      escola: 'Escola',
      turma: null,
    }),
  ),
  resumoDoPeriodo: jest.fn().mockResolvedValue({
    aulas_concluidas: 0,
    jogos_jogados: 0,
    xp_ganho: 0,
    tarefas_feitas: 0,
    tarefas_atrasadas: 0,
    medalha_desafio: null,
    certificados_novos: [],
  }),
}));
jest.mock('./responsaveis-relatorio-dados', () => ({
  progressoPorModulo: jest.fn().mockResolvedValue([]),
  ultimasAulas: jest.fn().mockResolvedValue([]),
  jogosRecentes: jest.fn().mockResolvedValue({ dias: 30, jogos: [] }),
  tarefasDoAluno: jest.fn().mockResolvedValue([]),
  certificadosValidos: jest.fn().mockResolvedValue([]),
}));

const identidades = new Map([
  [1, { userId: 1, role: Role.PLATFORM_ADMIN }],
  [2, { userId: 2, role: Role.ADMIN }],
  [5, { userId: 5, role: Role.TEACHER }],
  [6, { userId: 6, role: Role.TEACHER }],
  [7, { userId: 7, role: Role.USER }],
]);

describe('HTTP — responsáveis', () => {
  let app: NestFastifyApplication;
  let gestao: ReturnType<typeof montarGestao>;

  beforeEach(async () => {
    gestao = montarGestao();
    const publico = new ResponsaveisPublicoService(
      bancoFalso({
        ResponsavelAluno: gestao.tabelas.ResponsavelAluno,
        ResponsavelRelatorioLink: gestao.tabelas.ResponsavelRelatorioLink,
      }).dataSource as never,
    );
    const module = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'short', ttl: 1000, limit: 100 }]),
      ],
      controllers: [
        ResponsaveisGestaoController,
        ResponsaveisPublicoController,
      ],
      providers: [
        { provide: ResponsaveisService, useValue: gestao.servico },
        { provide: ResponsaveisPublicoService, useValue: publico },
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

  const chamar = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    usuario?: number,
    payload?: Record<string, unknown>,
  ) =>
    app.inject({
      method,
      url,
      payload,
      headers: {
        origin: 'http://localhost:5173',
        ...(usuario ? { 'x-fixture-user': String(usuario) } : {}),
      },
    });

  const base = '/turmas/40/alunos/7/responsaveis';

  it('aluno não usa nenhuma rota de responsáveis da gestão (e-mail nunca chega a ele)', async () => {
    await gestao.servico.adicionar(2, 40, 7, 'mae@exemplo.com');
    for (const [metodo, url] of [
      ['GET', base],
      ['GET', `${base}/1`],
      ['POST', `${base}/relatorio`],
      ['POST', `${base}/1/reenviar`],
    ] as const) {
      const resposta = await chamar(metodo, url, 7);
      expect(resposta.statusCode).toBe(403);
      expect(resposta.body).not.toContain('exemplo.com');
    }
    expect((await chamar('GET', base)).statusCode).toBe(403);
  });

  it('gestão no escopo lista mascarado; fora do escopo é 404', async () => {
    const criado = await chamar('POST', base, 5, { email: 'mae@exemplo.com' });
    expect(criado.statusCode).toBe(201);
    expect(criado.body).not.toContain('mae@exemplo.com');
    const lista = await chamar('GET', base, 2);
    expect(lista.statusCode).toBe(200);
    expect(lista.body).toContain('m***@exemplo.com');
    expect(lista.body).not.toContain('mae@exemplo.com');

    const editar = await chamar('GET', `${base}/1`, 5);
    expect(editar.json<{ email: string }>().email).toBe('mae@exemplo.com');
    expect(editar.headers['cache-control']).toBe('private, no-store');

    for (const ator of [6]) {
      const fora = await chamar('GET', base, ator);
      expect(fora.statusCode).toBe(404);
      expect(fora.body).not.toContain('exemplo.com');
    }
    expect(
      (await chamar('GET', '/turmas/40/alunos/8/responsaveis', 1)).statusCode,
    ).toBe(404);
  });

  it('relatório público: no-store, no-referrer e 404 genérico com os mesmos cabeçalhos', async () => {
    const token = gerarToken();
    gestao.tabelas.ResponsavelRelatorioLink.linhas.push({
      id: 50,
      aluno_id: 7,
      responsavel_id: null,
      origem: 'gestao',
      token_hash: hashToken(token),
      expira_em: new Date(Date.now() + 60000),
    });
    const ok = await chamar('GET', `/responsaveis/relatorio/${token}`);
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(ok.headers['referrer-policy']).toBe('no-referrer');
    expect(
      ok.json<{ aluno: { primeiro_nome: string } }>().aluno.primeiro_nome,
    ).toBe('Ana');

    const invalido = await chamar(
      'GET',
      `/responsaveis/relatorio/${gerarToken()}`,
    );
    const malformado = await chamar('GET', '/responsaveis/relatorio/abc');
    for (const resposta of [invalido, malformado]) {
      expect(resposta.statusCode).toBe(404);
      expect(resposta.json<{ message: string }>().message).toBe(
        'Link inválido ou expirado',
      );
      expect(resposta.headers['cache-control']).toBe('no-store');
      expect(resposta.headers['referrer-policy']).toBe('no-referrer');
    }
  });

  it('relatório público tem limite de 10 por minuto', async () => {
    const url = `/responsaveis/relatorio/${gerarToken()}`;
    for (let i = 0; i < 10; i++)
      expect((await chamar('GET', url)).statusCode).toBe(404);
    expect((await chamar('GET', url)).statusCode).toBe(429);
  });

  it('confirmar e descadastrar funcionam sem login; token malformado não passa', async () => {
    await gestao.servico.adicionar(2, 40, 7, 'mae@exemplo.com');
    const [, mensagem] = gestao.email.sendComposed.mock.calls[0] as [
      string,
      { content: { action: { url: string }; unsubscribe: { url: string } } },
    ];
    const confirmar = mensagem.content.action.url.split('#')[1];
    const descadastro = mensagem.content.unsubscribe.url.split('#')[1];

    const confirmado = await chamar(
      'POST',
      '/responsaveis/confirmar',
      undefined,
      {
        token: confirmar,
      },
    );
    expect(confirmado.statusCode).toBe(200);
    expect(confirmado.headers['referrer-policy']).toBe('no-referrer');
    const denovo = await chamar('POST', '/responsaveis/confirmar', undefined, {
      token: confirmar,
    });
    expect(denovo.statusCode).toBe(404);

    const saiu = await chamar('POST', '/responsaveis/descadastrar', undefined, {
      token: descadastro,
    });
    expect(saiu.statusCode).toBe(200);
    expect(gestao.tabelas.ResponsavelAluno.linhas[0].status).toBe(
      'descadastrado',
    );

    const ruim = await chamar('POST', '/responsaveis/descadastrar', undefined, {
      token: 'x',
    });
    expect(ruim.statusCode).toBe(400);
    expect(JSON.stringify(ruim.json())).toContain('Link inválido ou expirado');
  });
});
