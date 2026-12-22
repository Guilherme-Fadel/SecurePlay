import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';
import { Role } from './roles.enum';
import { RolesGuard, SOMENTE_LEITURA } from './roles.guard';
import {
  CAPACIDADES,
  ESCRITA_DA_PROPRIA_CONTA,
  SEM_DADOS_DE_ALUNOS,
  pode,
} from './permissoes';
import { PlatformAdminController } from '../admin/platform-admin.controller';

type Classe = new (...args: never[]) => unknown;
type Rota = {
  controlador: string;
  nome: string;
  metodo: RequestMethod;
  papeis: Role[] | undefined;
  propriaConta: boolean;
};

const LEITURA = new Set([
  RequestMethod.GET,
  RequestMethod.HEAD,
  RequestMethod.OPTIONS,
]);

function arquivosDeControlador(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return arquivosDeControlador(caminho);
    return nome.endsWith('.controller.ts') ? [caminho] : [];
  });
}

/** Todas as rotas HTTP do backend, lidas dos metadados dos controladores. */
function todasAsRotas(): Rota[] {
  const reflector = new Reflector();
  const rotas: Rota[] = [];
  for (const arquivo of arquivosDeControlador(join(__dirname, '..'))) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const modulo = require(arquivo) as Record<string, unknown>;
    for (const exportado of Object.values(modulo)) {
      if (typeof exportado !== 'function') continue;
      const controlador = exportado as Classe;
      if (Reflect.getMetadata(PATH_METADATA, controlador) === undefined)
        continue;
      const prototipo = controlador.prototype as Record<string, unknown>;
      for (const nome of Object.getOwnPropertyNames(prototipo)) {
        if (nome === 'constructor') continue;
        const handler = prototipo[nome];
        if (typeof handler !== 'function') continue;
        const metodo = Reflect.getMetadata(METHOD_METADATA, handler) as
          | RequestMethod
          | undefined;
        if (metodo === undefined) continue;
        const alvos = [handler as () => unknown, controlador];
        rotas.push({
          controlador: controlador.name,
          nome,
          metodo,
          papeis: reflector.getAllAndOverride<Role[] | undefined>(
            ROLES_KEY,
            alvos,
          ),
          propriaConta: !!reflector.getAllAndOverride<boolean>(
            ESCRITA_DA_PROPRIA_CONTA,
            alvos,
          ),
        });
      }
    }
  }
  return rotas;
}

describe('A7: suporte só lê (metadados de todas as rotas)', () => {
  const rotas = todasAsRotas();
  const escritas = rotas.filter((r) => !LEITURA.has(r.metodo));

  it('encontra as rotas do backend', () => {
    expect(rotas.length).toBeGreaterThan(150);
    expect(escritas.length).toBeGreaterThan(60);
  });

  it('nenhuma rota de escrita aceita o papel de suporte', () => {
    const abertas = escritas
      .filter((r) => r.papeis?.includes(Role.SUPPORT))
      .map((r) => `${r.controlador}.${r.nome}`);
    expect(abertas).toEqual([]);
  });

  it('escrita da própria conta não exige papel (vale para qualquer conta logada)', () => {
    const marcadas = escritas.filter((r) => r.propriaConta);
    expect(marcadas.length).toBeGreaterThan(0);
    for (const rota of marcadas)
      expect(`${rota.controlador}.${rota.nome}: ${String(rota.papeis)}`).toBe(
        `${rota.controlador}.${rota.nome}: undefined`,
      );
  });

  it('a coordenação não tem rota de gestão de pessoas, configurações, importação nem LGPD', () => {
    const proibidos = [
      'AdminController',
      'ConvitesController',
      'AdminLgpdController',
      'ImportacaoAlunosController',
      'OwnCompanyRegistrationController',
      'ResponsaveisController',
      'AdminUsuarioAtividadeController',
      'LoginExternoAdminController',
    ];
    const vazadas = rotas
      .filter(
        (r) =>
          proibidos.includes(r.controlador) &&
          r.papeis?.includes(Role.COORDINATOR),
      )
      .map((r) => `${r.controlador}.${r.nome}`);
    expect(vazadas).toEqual([]);
    const escritasDeTurma = escritas
      .filter(
        (r) =>
          r.controlador === 'TurmaAdminController' &&
          r.papeis?.includes(Role.COORDINATOR),
      )
      .map((r) => r.nome);
    expect(escritasDeTurma).toEqual([]);
  });

  it('a coordenação edita o pedagógico da turma', () => {
    for (const controlador of [
      'JornadaController',
      'TarefasController',
      'DesafiosController',
      'AoVivoController',
      'TurmaAvisosAdminController',
    ]) {
      const comCoordenacao = escritas.filter(
        (r) =>
          r.controlador === controlador && r.papeis?.includes(Role.COORDINATOR),
      );
      expect(`${controlador}: ${comCoordenacao.length > 0}`).toBe(
        `${controlador}: true`,
      );
    }
  });

  it('nenhuma rota aceita papel fora da enumeração', () => {
    const validos = new Set<string>(Object.values(Role));
    for (const rota of rotas)
      for (const papel of rota.papeis ?? [])
        expect(validos.has(papel)).toBe(true);
  });
});

describe('A7: leituras do suporte com dados pessoais vão para a auditoria', () => {
  it('eventos de auditoria (detalhes com e-mail de convite e apelido) não são "sem dados de alunos"', () => {
    const semDados = (nome: keyof PlatformAdminController) =>
      new Reflector().getAllAndOverride<boolean>(SEM_DADOS_DE_ALUNOS, [
        Object.getOwnPropertyDescriptor(PlatformAdminController.prototype, nome)
          ?.value as () => unknown,
        PlatformAdminController,
      ]);
    expect(semDados('listarEventosAuditoriaDaEmpresa')).toBeFalsy();
    expect(semDados('listarConvitesDaEmpresa')).toBeFalsy();
    expect(semDados('listarEmpresas')).toBe(true);
  });
});

describe('A7: matriz de capacidades', () => {
  it('suporte não tem nenhuma capacidade de escrita', () => {
    const escritas = Object.entries(CAPACIDADES)
      .filter(([, papeis]) => (papeis as readonly Role[]).includes(Role.SUPPORT))
      .map(([nome]) => nome);
    expect(escritas.sort()).toEqual(['plataforma.ler', 'turma.ver']);
  });

  it('coordenação: vê e edita o pedagógico, sem gerir a escola nem os alunos', () => {
    const coord = { role: Role.COORDINATOR };
    expect(pode(coord, 'turma.ver')).toBe(true);
    expect(pode(coord, 'turma.editar_pedagogico')).toBe(true);
    expect(pode(coord, 'escola.ver_turmas')).toBe(true);
    expect(pode(coord, 'escola.avisar_turma')).toBe(true);
    expect(pode(coord, 'escola.relatorios')).toBe(true);
    expect(pode(coord, 'escola.gerir')).toBe(false);
    expect(pode(coord, 'turma.gerir_alunos')).toBe(false);
    expect(pode(coord, 'plataforma.ler')).toBe(false);
  });

  it('aluno não tem capacidade nenhuma', () => {
    for (const capacidade of Object.keys(CAPACIDADES))
      expect(
        pode({ role: Role.USER }, capacidade as keyof typeof CAPACIDADES),
      ).toBe(false);
  });
});

describe('A7: RolesGuard recusa escrita do suporte', () => {
  function contexto(
    metodo: string,
    role: Role,
    metadados: { papeis?: Role[]; propriaConta?: boolean } = {},
  ) {
    const handler = () => undefined;
    class Controlador {}
    if (metadados.papeis)
      Reflect.defineMetadata(ROLES_KEY, metadados.papeis, handler);
    if (metadados.propriaConta)
      Reflect.defineMetadata(ESCRITA_DA_PROPRIA_CONTA, true, handler);
    return {
      getHandler: () => handler,
      getClass: () => Controlador,
      switchToHttp: () => ({
        getRequest: () => ({ method: metodo, user: { role } }),
      }),
    } as unknown as ExecutionContext;
  }
  const guard = new RolesGuard(new Reflector());

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    '%s sem @Roles: 403 para o suporte',
    (metodo) => {
      expect(() => guard.canActivate(contexto(metodo, Role.SUPPORT))).toThrow(
        new ForbiddenException(SOMENTE_LEITURA),
      );
    },
  );

  it('escrita que aceitasse o suporte por engano continua recusada', () => {
    expect(() =>
      guard.canActivate(
        contexto('POST', Role.SUPPORT, {
          papeis: [Role.PLATFORM_ADMIN, Role.SUPPORT],
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('leitura e escrita da própria conta passam', () => {
    expect(
      guard.canActivate(
        contexto('GET', Role.SUPPORT, { papeis: [Role.SUPPORT] }),
      ),
    ).toBe(true);
    expect(
      guard.canActivate(contexto('POST', Role.SUPPORT, { propriaConta: true })),
    ).toBe(true);
  });

  it('outros papéis seguem a regra de antes', () => {
    expect(guard.canActivate(contexto('POST', Role.USER))).toBe(true);
    expect(() =>
      guard.canActivate(
        contexto('POST', Role.COORDINATOR, { papeis: [Role.ADMIN] }),
      ),
    ).toThrow(ForbiddenException);
    expect(
      guard.canActivate(
        contexto('POST', Role.COORDINATOR, {
          papeis: [Role.ADMIN, Role.COORDINATOR],
        }),
      ),
    ).toBe(true);
  });
});
