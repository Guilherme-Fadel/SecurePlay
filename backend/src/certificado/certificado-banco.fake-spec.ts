import { FindOperator } from 'typeorm';

/** Banco em memória mínimo para os specs do certificado (sem MySQL). */
type Linha = Record<string, unknown>;

function casa(linha: Linha, where: Linha = {}): boolean {
  return Object.entries(where).every(([campo, esperado]) => {
    if (esperado instanceof FindOperator) {
      if (esperado.type === 'in')
        return (esperado.value as unknown as unknown[]).includes(linha[campo]);
      throw new Error(`Operador não suportado: ${esperado.type}`);
    }
    return linha[campo] === esperado;
  });
}

export function repositorio(linhas: Linha[] = []) {
  let proximo = linhas.reduce((max, l) => Math.max(max, Number(l.id ?? 0)), 0);
  return {
    linhas,
    find: jest.fn(({ where }: { where?: Linha } = {}) =>
      Promise.resolve(linhas.filter((l) => casa(l, where))),
    ),
    findOne: jest.fn(({ where }: { where?: Linha }) =>
      Promise.resolve(linhas.find((l) => casa(l, where)) ?? null),
    ),
    exists: jest.fn(({ where }: { where?: Linha }) =>
      Promise.resolve(linhas.some((l) => casa(l, where))),
    ),
    create: jest.fn((valor: Linha) => ({ ...valor })),
    save: jest.fn((valor: Linha) => {
      const salvo = { ...valor, id: valor.id ?? ++proximo };
      linhas.push(salvo);
      return Promise.resolve(salvo);
    }),
    update: jest.fn((id: number, valor: Linha) => {
      const alvo = linhas.find((l) => l.id === id);
      if (alvo) Object.assign(alvo, valor);
      return Promise.resolve({ affected: alvo ? 1 : 0 });
    }),
    createQueryBuilder: jest.fn(() => {
      let id: unknown;
      const qb = {
        setLock: () => qb,
        where: (_sql: string, params: { id: unknown }) => {
          id = params.id;
          return qb;
        },
        getOne: () => Promise.resolve(linhas.find((l) => l.id === id) ?? null),
      };
      return qb;
    }),
  };
}

export type RepoFalso = ReturnType<typeof repositorio>;

export function bancoFalso(
  tabelas: Record<string, RepoFalso>,
  progresso: (params: unknown[]) => Linha[] = () => [],
) {
  const manager = {
    query: jest.fn((_sql: string, params: unknown[]) =>
      Promise.resolve(progresso(params)),
    ),
    getRepository: (entidade: { name: string }) => {
      const repo = tabelas[entidade.name];
      if (!repo) throw new Error(`Repositório inesperado: ${entidade.name}`);
      return repo;
    },
  };
  const transacoes = { total: 0 };
  const dataSource = {
    manager,
    getRepository: manager.getRepository,
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => {
      transacoes.total++;
      return Promise.resolve(cb(manager));
    }),
  };
  return { dataSource, manager, transacoes };
}
