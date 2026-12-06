import { FindOperator } from 'typeorm';

/** Banco em memória mínimo para os specs dos responsáveis (sem MySQL). */
type Linha = Record<string, unknown>;

const comparavel = (valor: unknown): number | string =>
  valor instanceof Date ? valor.getTime() : (valor as number | string);

function operador(op: FindOperator<unknown>, atual: unknown): boolean {
  const esperado = op.value;
  switch (op.type) {
    case 'in':
      return (esperado as unknown[]).includes(atual);
    case 'isNull':
      return atual === null || atual === undefined;
    case 'lessThan':
      return (
        atual !== null &&
        atual !== undefined &&
        comparavel(atual) < comparavel(esperado)
      );
    case 'moreThan':
      return (
        atual !== null &&
        atual !== undefined &&
        comparavel(atual) > comparavel(esperado)
      );
    case 'moreThanOrEqual':
      return (
        atual !== null &&
        atual !== undefined &&
        comparavel(atual) >= comparavel(esperado)
      );
    case 'or':
      return (esperado as FindOperator<unknown>[]).some((o) =>
        operador(o, atual),
      );
    case 'and':
      return (esperado as FindOperator<unknown>[]).every((o) =>
        operador(o, atual),
      );
    default:
      throw new Error(`Operador não suportado: ${op.type}`);
  }
}

function casa(linha: Linha, where: Linha = {}): boolean {
  return Object.entries(where).every(([campo, esperado]) =>
    esperado instanceof FindOperator
      ? operador(esperado, linha[campo])
      : comparavel(linha[campo]) === comparavel(esperado),
  );
}

type Busca = { where?: Linha; take?: number; order?: Record<string, string> };

export function repositorio(linhas: Linha[] = []) {
  let proximo = linhas.reduce((max, l) => Math.max(max, Number(l.id ?? 0)), 0);
  const filtrar = ({ where, take, order }: Busca = {}) => {
    let lista = linhas.filter((l) => casa(l, where));
    const [campo, sentido] = Object.entries(order ?? {})[0] ?? [];
    if (campo)
      lista = [...lista].sort(
        (a, b) =>
          (comparavel(a[campo]) > comparavel(b[campo]) ? 1 : -1) *
          (sentido === 'DESC' ? -1 : 1),
      );
    return take ? lista.slice(0, take) : lista;
  };
  return {
    linhas,
    find: jest.fn((busca?: Busca) =>
      Promise.resolve(filtrar(busca).map((l) => ({ ...l }))),
    ),
    findOne: jest.fn((busca: Busca) => {
      const linha = filtrar(busca)[0];
      return Promise.resolve(linha ? { ...linha } : null);
    }),
    count: jest.fn((busca?: Busca) => Promise.resolve(filtrar(busca).length)),
    exists: jest.fn((busca: Busca) =>
      Promise.resolve(filtrar(busca).length > 0),
    ),
    create: jest.fn((valor: Linha) => ({ ...valor })),
    save: jest.fn((valor: Linha) => {
      const salvo = {
        created_at: new Date(),
        ...valor,
        id: valor.id ?? ++proximo,
      };
      linhas.push(salvo);
      return Promise.resolve({ ...salvo });
    }),
    update: jest.fn((criterio: number | Linha, valor: Linha) => {
      const alvos = linhas.filter((l) =>
        typeof criterio === 'number' ? l.id === criterio : casa(l, criterio),
      );
      for (const alvo of alvos) Object.assign(alvo, valor);
      return Promise.resolve({ affected: alvos.length });
    }),
    delete: jest.fn((criterio: Linha) => {
      let removidas = 0;
      for (let i = linhas.length - 1; i >= 0; i--)
        if (casa(linhas[i], criterio)) {
          linhas.splice(i, 1);
          removidas++;
        }
      return Promise.resolve({ affected: removidas });
    }),
  };
}

export type RepoFalso = ReturnType<typeof repositorio>;

export function bancoFalso(tabelas: Record<string, RepoFalso>) {
  const manager = {
    query: jest.fn(() => Promise.resolve([])),
    getRepository: (entidade: { name: string }) => {
      const repo = tabelas[entidade.name];
      if (!repo) throw new Error(`Repositório inesperado: ${entidade.name}`);
      return repo;
    },
  };
  const dataSource = {
    manager,
    getRepository: manager.getRepository,
    transaction: jest.fn((cb: (m: typeof manager) => unknown) =>
      Promise.resolve(cb(manager)),
    ),
  };
  return { dataSource, manager };
}
