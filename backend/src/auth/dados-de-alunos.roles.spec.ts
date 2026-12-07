import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';
import { Role } from './roles.enum';
import { JornadaController } from '../turma/jornada.controller';
import { TurmaAdminController } from '../turma/turma-admin.controller';
import {
  TurmaPlatformController,
  TurmaPlatformGlobalController,
} from '../turma/turma-platform.controller';
import {
  TurmaAvisosAdminController,
  TurmaAvisosPlatformController,
} from '../turma/turma-avisos.controller';
import { TarefasController } from '../turma/tarefas/tarefas.controller';
import { DesafiosController } from '../turma/desafios/desafios.controller';
import { TurmaPainelController } from '../admin/professor/turma-painel.controller';
import { AdminController } from '../admin/admin.controller';
import {
  AdminUsuarioAtividadeController,
  PlatformAcessosGlobaisController,
  PlatformUsuarioAtividadeController,
} from '../admin/usuarios/usuario-atividade.controller';
import { RelatoriosController } from '../admin/relatorios/relatorios.controller';
import {
  AdminLgpdController,
  PlatformLgpdController,
} from '../admin/lgpd/lgpd.controller';
import {
  AdminPainelController,
  PlatformAdminPainelController,
} from '../admin/painel/admin-painel.controller';
import { PlatformAdminController } from '../admin/platform-admin.controller';
import { PlatformRecordsController } from '../admin/platform-records.controller';

/**
 * S10: nome real, e-mail, telefone, nascimento, usuário e código de acesso de
 * aluno só saem para a gestão (professor das turmas, admin da escola,
 * plataforma). Toda rota destes controladores precisa exigir um papel de gestão;
 * uma rota nova sem `@Roles` ficaria aberta a qualquer aluno logado.
 */
const CONTROLADORES_DE_GESTAO = [
  JornadaController,
  TurmaAdminController,
  TurmaPlatformController,
  TurmaPlatformGlobalController,
  TurmaAvisosAdminController,
  TurmaAvisosPlatformController,
  TarefasController,
  DesafiosController,
  TurmaPainelController,
  AdminController,
  AdminUsuarioAtividadeController,
  PlatformUsuarioAtividadeController,
  PlatformAcessosGlobaisController,
  RelatoriosController,
  AdminLgpdController,
  PlatformLgpdController,
  AdminPainelController,
  PlatformAdminPainelController,
  PlatformAdminController,
  PlatformRecordsController,
];

const GESTAO = new Set<Role>([
  Role.TEACHER,
  Role.COORDINATOR,
  Role.ADMIN,
  Role.PLATFORM_ADMIN,
  Role.SUPPORT,
]);

function rotas(controlador: new (...args: never[]) => unknown) {
  const prototipo = controlador.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(prototipo)
    .filter((nome) => nome !== 'constructor')
    .map((nome) => ({ nome, handler: prototipo[nome] }))
    .filter(
      (rota): rota is { nome: string; handler: () => unknown } =>
        typeof rota.handler === 'function' &&
        Reflect.getMetadata('method', rota.handler) !== undefined,
    );
}

describe('rotas com dados de alunos exigem papel de gestão', () => {
  const reflector = new Reflector();

  it.each(CONTROLADORES_DE_GESTAO.map((c) => [c.name, c] as const))(
    '%s',
    (_nome, controlador) => {
      const lista = rotas(controlador);
      expect(lista.length).toBeGreaterThan(0);
      for (const { nome, handler } of lista) {
        const papeis = reflector.getAllAndOverride<Role[] | undefined>(
          ROLES_KEY,
          [handler, controlador],
        );
        // Mensagem de falha aponta a rota sem `@Roles`.
        expect(papeis ? nome : `${nome} sem @Roles`).toBe(nome);
        expect(papeis!.length).toBeGreaterThan(0);
        expect(papeis).not.toContain(Role.USER);
        for (const papel of papeis!) expect(GESTAO.has(papel)).toBe(true);
      }
    },
  );
});
