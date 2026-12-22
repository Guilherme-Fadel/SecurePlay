import { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { ROLES_KEY } from '../auth/roles.decorator';
import { Role } from '../auth/roles.enum';
import { SEM_DADOS_DE_ALUNOS } from '../auth/permissoes';
import { Turma } from '../turma/entities/turma.entity';
import { Usuario } from '../usuario/usuario.entity';
import { LeituraDoSuporteInterceptor } from './leitura-do-suporte.interceptor';

function montar() {
  const registrar = jest.fn().mockResolvedValue(undefined);
  const repos = new Map<unknown, { findOne: jest.Mock }>([
    [Turma, { findOne: jest.fn().mockResolvedValue({ id: 3, empresa_id: 10 }) }],
    [
      Usuario,
      { findOne: jest.fn().mockResolvedValue({ id: 4, empresa_id: 20 }) },
    ],
  ]);
  const dataSource = { getRepository: (e: unknown) => repos.get(e) };
  const interceptor = new LeituraDoSuporteInterceptor(
    new Reflector(),
    dataSource as never,
    { registrar } as never,
  );
  return { interceptor, registrar, repos };
}

function contexto(
  pedido: Record<string, unknown>,
  metadados: { papeis?: Role[]; semDados?: boolean } = {
    papeis: [Role.PLATFORM_ADMIN, Role.SUPPORT],
  },
) {
  const handler = () => undefined;
  class Controlador {}
  if (metadados.papeis)
    Reflect.defineMetadata(ROLES_KEY, metadados.papeis, handler);
  if (metadados.semDados)
    Reflect.defineMetadata(SEM_DADOS_DE_ALUNOS, true, handler);
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => Controlador,
    switchToHttp: () => ({ getRequest: () => pedido }),
  } as unknown as ExecutionContext;
}

const proximo: CallHandler = { handle: () => of('ok') };
const suporte = { userId: 8, role: Role.SUPPORT };
const esperar = () => new Promise((r) => setImmediate(r));

describe('A7: leituras do suporte vão para a auditoria', () => {
  it('leitura de alunos de uma turma registra na escola da turma', async () => {
    const { interceptor, registrar } = montar();
    interceptor.intercept(
      contexto({
        method: 'GET',
        routeOptions: { url: '/turmas/:turmaId/painel' },
        params: { turmaId: '3' },
        user: suporte,
      }),
      proximo,
    );
    await esperar();
    expect(registrar).toHaveBeenCalledWith({
      empresaId: 10,
      atorId: 8,
      acao: 'suporte.leitura',
      alvoTipo: 'turma',
      alvoId: 3,
      detalhes: { rota: '/turmas/:turmaId/painel' },
    });
  });

  it('empresa da rota e pessoa consultada', async () => {
    const { interceptor, registrar, repos } = montar();
    interceptor.intercept(
      contexto({
        method: 'GET',
        routeOptions: { url: '/platform/admin/usuarios/:usuarioId/privacidade' },
        params: { usuarioId: '4' },
        user: suporte,
      }),
      proximo,
    );
    await esperar();
    expect(repos.get(Usuario)!.findOne).toHaveBeenCalled();
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        empresaId: 20,
        alvoTipo: 'usuario',
        alvoId: 4,
      }),
    );
  });

  it('atividade da pessoa (`usuarios/:id`) registra a pessoa consultada', async () => {
    const { interceptor, registrar } = montar();
    interceptor.intercept(
      contexto({
        method: 'GET',
        routeOptions: {
          url: '/platform/admin/empresas/:empresaId/usuarios/:id/atividade',
        },
        params: { empresaId: '20', id: '4' },
        user: suporte,
      }),
      proximo,
    );
    await esperar();
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        empresaId: 20,
        alvoTipo: 'usuario',
        alvoId: 4,
      }),
    );
  });

  it('a mesma leitura repetida entra uma vez na janela', async () => {
    const { interceptor, registrar } = montar();
    const pedido = {
      method: 'GET',
      routeOptions: { url: '/platform/admin/empresas/:empresaId/usuarios' },
      params: { empresaId: '10' },
      user: suporte,
    };
    interceptor.intercept(contexto(pedido), proximo);
    interceptor.intercept(contexto(pedido), proximo);
    await esperar();
    expect(registrar).toHaveBeenCalledTimes(1);
  });

  it('não registra plataforma, rota sem dados de alunos, rota da própria conta nem escrita', async () => {
    const { interceptor, registrar } = montar();
    const base = {
      method: 'GET',
      routeOptions: { url: '/x' },
      params: { empresaId: '10' },
    };
    interceptor.intercept(
      contexto({ ...base, user: { userId: 1, role: Role.PLATFORM_ADMIN } }),
      proximo,
    );
    interceptor.intercept(
      contexto(
        { ...base, user: suporte },
        { papeis: [Role.SUPPORT], semDados: true },
      ),
      proximo,
    );
    interceptor.intercept(contexto({ ...base, user: suporte }, {}), proximo);
    interceptor.intercept(
      contexto({ ...base, method: 'POST', user: suporte }),
      proximo,
    );
    await esperar();
    expect(registrar).not.toHaveBeenCalled();
  });
});
