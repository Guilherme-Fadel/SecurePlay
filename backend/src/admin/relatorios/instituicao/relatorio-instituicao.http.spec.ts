import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../../../auth/roles.enum';
import { RolesGuard } from '../../../auth/roles.guard';
import { CsrfGuard } from '../../../auth/csrf.guard';
import { RelatorioInstituicaoController } from './relatorio-instituicao.controller';
import { RelatorioInstituicaoService } from './relatorio-instituicao.service';

const identidades = new Map([
  [1, { userId: 1, role: Role.ADMIN }],
  [2, { userId: 2, role: Role.ADMIN }],
  [3, { userId: 3, role: Role.USER }],
  [5, { userId: 5, role: Role.TEACHER }],
  [9, { userId: 9, role: Role.PLATFORM_ADMIN }],
]);
/** Escola de cada administrador; o 2 é de outra escola. */
const escolas = new Map([
  [1, 10],
  [2, 20],
]);

// Teste HTTP em memória. A identidade é uma fixture, não substitui testes de JWT/CSRF.
describe('HTTP — relatório da instituição', () => {
  let app: NestFastifyApplication;
  const service = {
    empresaDoAdministrador: jest.fn((id: number) => {
      const empresa = escolas.get(id);
      if (!empresa)
        return Promise.reject(
          new NotFoundException(
            'Empresa não encontrada para este administrador',
          ),
        );
      return Promise.resolve(empresa);
    }),
    relatorio: jest.fn((empresaId: number) =>
      empresaId === 404
        ? Promise.reject(new NotFoundException('Empresa não encontrada'))
        : Promise.resolve({ empresa: { id: empresaId } }),
    ),
    planilha: jest.fn().mockResolvedValue({
      nome: 'relatorio-escola-6-meses-2026-12-06.csv',
      conteudo: '﻿Relatório da escola\r\n',
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [RelatorioInstituicaoController],
      providers: [
        { provide: RelatorioInstituicaoService, useValue: service },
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
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  const get = (url: string, usuario: number) =>
    app.inject({
      method: 'GET',
      url,
      headers: { 'x-fixture-user': String(usuario) },
    });

  it('admin da escola vê o relatório da própria escola, pelo id da conta', async () => {
    const resposta = await get(
      '/admin/empresa/relatorio-instituicao?meses=12',
      1,
    );
    expect(resposta.statusCode).toBe(200);
    expect(service.empresaDoAdministrador).toHaveBeenCalledWith(1);
    expect(service.relatorio).toHaveBeenCalledWith(10, 12);
  });

  it('admin de outra escola só alcança a própria; não há id de escola na rota dele', async () => {
    const resposta = await get(
      '/admin/empresa/relatorio-instituicao?empresaId=10',
      2,
    );
    expect(resposta.statusCode).toBe(200);
    expect(service.relatorio).toHaveBeenCalledWith(20, 6);
    const plataforma = await get(
      '/platform/admin/empresas/10/relatorio-instituicao',
      2,
    );
    expect(plataforma.statusCode).toBe(403);
    const planilha = await get(
      '/platform/admin/empresas/10/relatorio-instituicao/csv',
      2,
    );
    expect(planilha.statusCode).toBe(403);
    expect(service.relatorio).toHaveBeenCalledTimes(1);
    expect(service.planilha).not.toHaveBeenCalled();
  });

  it('administrador sem escola recebe 404', async () => {
    escolas.delete(2);
    try {
      const resposta = await get('/admin/empresa/relatorio-instituicao', 2);
      expect(resposta.statusCode).toBe(404);
      expect(service.relatorio).not.toHaveBeenCalled();
    } finally {
      escolas.set(2, 20);
    }
  });

  it.each([
    [5, 'professor'],
    [3, 'aluno'],
  ])('perfil %s (%s) recebe 403 em todas as rotas', async (usuario) => {
    for (const url of [
      '/admin/empresa/relatorio-instituicao',
      '/admin/empresa/relatorio-instituicao/csv',
      '/platform/admin/empresas/10/relatorio-instituicao',
      '/platform/admin/empresas/10/relatorio-instituicao/csv',
    ]) {
      expect((await get(url, usuario)).statusCode).toBe(403);
    }
    expect(service.relatorio).not.toHaveBeenCalled();
    expect(service.planilha).not.toHaveBeenCalled();
  });

  it('plataforma escolhe a escola pela rota; a rota da escola não é dela', async () => {
    const resposta = await get(
      '/platform/admin/empresas/7/relatorio-instituicao?meses=3',
      9,
    );
    expect(resposta.statusCode).toBe(200);
    expect(service.relatorio).toHaveBeenCalledWith(7, 3);
    expect(
      (await get('/admin/empresa/relatorio-instituicao', 9)).statusCode,
    ).toBe(403);
  });

  it('plataforma: escola inexistente 404 e id inválido 400', async () => {
    expect(
      (await get('/platform/admin/empresas/404/relatorio-instituicao', 9))
        .statusCode,
    ).toBe(404);
    expect(
      (await get('/platform/admin/empresas/abc/relatorio-instituicao', 9))
        .statusCode,
    ).toBe(400);
  });

  it('período fora de 3, 6 ou 12 cai no padrão de 6 meses', async () => {
    await get('/platform/admin/empresas/7/relatorio-instituicao?meses=99', 9);
    expect(service.relatorio).toHaveBeenCalledWith(7, 6);
  });

  it('planilha sai como anexo CSV sem cache, registrada com o ator', async () => {
    const escola = await get(
      '/admin/empresa/relatorio-instituicao/csv?meses=3',
      1,
    );
    expect(escola.statusCode).toBe(200);
    expect(escola.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(escola.headers['content-disposition']).toBe(
      'attachment; filename="relatorio-escola-6-meses-2026-12-06.csv"',
    );
    expect(escola.headers['cache-control']).toBe('no-store');
    expect(escola.body.startsWith('﻿')).toBe(true);
    expect(service.planilha).toHaveBeenCalledWith(10, 1, 3);

    const plataforma = await get(
      '/platform/admin/empresas/7/relatorio-instituicao/csv',
      9,
    );
    expect(plataforma.statusCode).toBe(200);
    expect(service.planilha).toHaveBeenLastCalledWith(7, 9, 6);
  });

  it('todas as rotas têm limite de 10 pedidos por minuto', () => {
    const proto = RelatorioInstituicaoController.prototype as unknown as Record<
      string,
      object
    >;
    for (const nome of [
      'daEscola',
      'planilhaDaEscola',
      'daEmpresa',
      'planilhaDaEmpresa',
    ]) {
      const handler = proto[nome];
      expect(Reflect.getMetadata('THROTTLER:LIMITshort', handler)).toBe(10);
      expect(Reflect.getMetadata('THROTTLER:TTLshort', handler)).toBe(60000);
    }
  });
});
