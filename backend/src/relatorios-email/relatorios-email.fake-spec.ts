import { Role } from '../auth/roles.enum';
import {
  bancoFalso,
  repositorio,
} from '../responsaveis/responsaveis-banco.fake-spec';

/**
 * Banco em memória dos relatórios por e-mail: a tabela de preferências (chave
 * usuario_id + tipo, com `insert` que recusa duplicata) e as contas. Atores:
 * 1 plataforma, 2 admin da escola 3, 5 e 6 professores da escola 3, 7 aluno.
 */
export const CONTAS = [
  { id: 1, role: Role.PLATFORM_ADMIN, active: true, empresa_id: null },
  { id: 2, role: Role.ADMIN, active: true, empresa_id: 3 },
  { id: 5, role: Role.TEACHER, active: true, empresa_id: 3 },
  { id: 6, role: Role.TEACHER, active: true, empresa_id: 3 },
  { id: 7, role: Role.USER, active: true, empresa_id: 3 },
];

export function preferencias(linhas: Array<Record<string, unknown>> = []) {
  const repo = repositorio(linhas);
  return Object.assign(repo, {
    insert: jest.fn((valor: Record<string, unknown>) => {
      if (
        linhas.some(
          (l) => l.usuario_id === valor.usuario_id && l.tipo === valor.tipo,
        )
      )
        return Promise.reject(
          Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY' }),
        );
      linhas.push({ ...valor });
      return Promise.resolve({ identifiers: [] });
    }),
  });
}

export function bancoDosRelatorios(
  linhas: Array<Record<string, unknown>> = [],
) {
  process.env.JWT_SECRET = 'segredo-de-teste';
  const tabelas = {
    RelatorioEmailPreferencia: preferencias(linhas),
    Usuario: repositorio(CONTAS.map((c) => ({ ...c }))),
  };
  return { tabelas, ...bancoFalso(tabelas) };
}

export const emailFalso = () => ({
  sendComposed: jest.fn().mockResolvedValue(undefined),
  orcamentoDisponivel: jest.fn().mockResolvedValue(true),
  siteUrl: (caminho: string, fragmento?: string) =>
    `https://secureplaybr.com${caminho}${fragmento ? `#${fragmento}` : ''}`,
});
