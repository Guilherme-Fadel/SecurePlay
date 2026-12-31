import { Role } from '../auth/roles.enum';
import { linhasDoRanking } from './ranking-participantes.fixture';
import { resolveCompanyParameters } from '../config/features';
import { DashboardService } from './dashboard.service';
import { defaultRankName } from './rank-key';

/**
 * S10: o nome real do aluno só aparece para ele mesmo. Colegas aparecem pelo
 * apelido aprovado ou pelo rótulo neutro (`Aventureiro XXXX`), e nenhum outro
 * dado pessoal (e-mail, telefone, nascimento, usuário, código) sai no ranking,
 * seja quem pede um aluno ou a gestão.
 */

interface Pessoa {
  id: number;
  role: Role;
  name: string;
  nickname: string | null;
  email: string | null;
  phone: string | null;
  birth_date: string | null;
  username: string | null;
  login_code: string | null;
}

const ALUNOS: Pessoa[] = [
  {
    id: 7,
    role: Role.USER,
    name: 'Eduarda Viewer Prado',
    nickname: null,
    email: 'eduarda.prado@escola.test',
    phone: '11911110007',
    birth_date: '2013-04-07',
    username: 'eduarda.prado',
    login_code: 'SP-0007-XYZ',
  },
  {
    id: 11,
    role: Role.USER,
    name: 'Ana Clara Souza',
    nickname: 'Raio',
    email: 'ana.souza@escola.test',
    phone: '11911110011',
    birth_date: '2013-02-11',
    username: 'ana.souza',
    login_code: 'SP-0011-ABC',
  },
  {
    id: 12,
    role: Role.USER,
    name: 'Bruno Lima Costa',
    nickname: null,
    email: 'bruno.costa@escola.test',
    phone: '11911110012',
    birth_date: '2012-12-12',
    username: 'bruno.costa',
    login_code: 'SP-0012-DEF',
  },
  {
    id: 13,
    role: Role.USER,
    name: 'Caio Mendes Rocha',
    // Nome padrão antigo, que revelava o id interno.
    nickname: 'Aventureiro 13',
    email: null,
    phone: null,
    birth_date: '2014-01-13',
    username: 'caio.rocha',
    login_code: 'SP-0013-GHI',
  },
];

const PROFESSORA: Pessoa = {
  id: 90,
  role: Role.TEACHER,
  name: 'Professora Helena',
  nickname: null,
  email: 'helena@escola.test',
  phone: '11999990090',
  birth_date: '1985-05-05',
  username: 'helena',
  login_code: null,
};
const ADMIN: Pessoa = { ...PROFESSORA, id: 91, role: Role.ADMIN };

const XP: Record<number, number> = { 7: 30, 11: 90, 12: 120, 13: 60 };

function registro(pessoa: Pessoa) {
  return {
    ...pessoa,
    empresa_id: 3,
    empresa: { id: 3, nome: 'Escola A' },
    trial_started_at: null,
  };
}

function dadosPessoais(pessoas: Pessoa[]) {
  return pessoas.flatMap((p) =>
    [p.name, p.email, p.phone, p.birth_date, p.username, p.login_code].filter(
      (valor): valor is string => !!valor,
    ),
  );
}

function servico(viewer: Pessoa) {
  const builder = () => {
    const query: Record<string, jest.Mock> = {
      leftJoinAndSelect: jest.fn(() => query),
      leftJoin: jest.fn(() => query),
      select: jest.fn(() => query),
      addSelect: jest.fn(() => query),
      where: jest.fn(() => query),
      andWhere: jest.fn(() => query),
      // Entrada do próprio leitor (gestão não tem estatísticas de aluno).
      getOne: jest.fn().mockResolvedValue(
        viewer.role === Role.USER
          ? {
              usuario_id: viewer.id,
              total_points: 30,
              usuario: registro(viewer),
            }
          : null,
      ),
      // A consulta traz a entidade completa, como o TypeORM faz no join.
      getRawMany: jest.fn(async () => linhasDoRanking(await query.getMany())),
      getMany: jest.fn().mockResolvedValue(
        ALUNOS.map((aluno) => ({
          usuario_id: aluno.id,
          total_points: XP[aluno.id],
          current_streak: 0,
          last_checkin_date: null,
          usuario: registro(aluno),
        })),
      ),
    };
    return query;
  };
  const parameters = resolveCompanyParameters({ globalRankingEnabled: true });
  const dataSource = {
    getRepository: jest.fn().mockReturnValue({
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(registro(viewer)),
    }),
    query: jest.fn().mockResolvedValue([]),
    transaction: jest.fn(),
  };
  const redis = {
    get: jest.fn().mockResolvedValue(null),
    mget: jest.fn((keys: string[]) =>
      Promise.resolve(
        keys.map((key) => {
          const id = /:xp:(\d+)$/.exec(key)?.[1];
          if (id) return String(XP[Number(id)] ?? 0);
          // Só o aluno com nome padrão antigo fez desafios na semana.
          return key.endsWith(':challenges:13') ? '5' : '0';
        }),
      ),
    ),
  };
  const service = new DashboardService(
    {
      findOne: jest
        .fn()
        .mockResolvedValue({ usuario_id: viewer.id, total_points: 30 }),
      createQueryBuilder: jest.fn(builder),
    } as never,
    dataSource as never,
    {} as never,
    redis as never,
    {} as never,
    { emit: jest.fn() } as never,
    { generatePresignedGetUrl: jest.fn() } as never,
    {} as never,
    {
      forUser: jest.fn().mockResolvedValue(parameters),
      requireFeature: jest.fn().mockResolvedValue(parameters),
    } as never,
  );
  return (options: Record<string, unknown> = {}) =>
    service.getRanking(viewer.id, 'company', true, options) as Promise<{
      leaderboard: Array<{ name: string; isCurrentUser?: boolean }>;
      top: Array<{ name: string }>;
      currentUser: { name: string } | null;
      weeklyHighlights?: Array<{ user: { name: string } }>;
    }>;
}

const nomes = (entries: Array<{ name: string }>) =>
  entries.map((entry) => entry.name).sort();

describe('ranking: nome real só para o próprio aluno', () => {
  beforeAll(() => {
    process.env.RANKING_KEY_SECRET = 'segredo-de-teste';
  });

  it('aluno vê colegas pelo apelido ou rótulo neutro e só o próprio nome', async () => {
    const ranking = await servico(ALUNOS[0])();

    expect(nomes(ranking.leaderboard)).toEqual(
      [
        'Eduarda Viewer Prado',
        'Raio',
        defaultRankName(12),
        defaultRankName(13),
      ].sort(),
    );
    expect(ranking.currentUser?.name).toBe('Eduarda Viewer Prado');

    const json = JSON.stringify(ranking);
    for (const dado of dadosPessoais(ALUNOS.slice(1)))
      expect(json).not.toContain(dado);
    // O nome padrão antigo revelava o id interno.
    expect(json).not.toContain('Aventureiro 13');
    // Do próprio aluno, só o nome: nada de e-mail, telefone, nascimento ou acesso.
    for (const dado of dadosPessoais([ALUNOS[0]]).slice(1))
      expect(json).not.toContain(dado);
  });

  it('destaques da semana também usam apelido ou rótulo neutro', async () => {
    const ranking = await servico(ALUNOS[0])();
    const destaques = ranking.weeklyHighlights ?? [];
    expect(destaques.map((d) => d.user.name)).toEqual(
      expect.arrayContaining([defaultRankName(12), defaultRankName(13)]),
    );
    for (const destaque of destaques)
      expect(['Raio', defaultRankName(12), defaultRankName(13)]).toContain(
        destaque.user.name,
      );
  });

  it('ranking por categoria não expõe dados de colegas', async () => {
    const ranking = await servico(ALUNOS[0])({
      category: 'xp',
      unit: 'students',
    });
    const json = JSON.stringify(ranking);
    for (const dado of dadosPessoais(ALUNOS.slice(1)))
      expect(json).not.toContain(dado);
    expect(json).not.toContain('Aventureiro 13');
  });

  it.each([
    ['professor', PROFESSORA],
    ['admin', ADMIN],
  ])(
    'gestão (%s) vê o mesmo ranking anônimo, sem participar',
    async (_papel, gestor) => {
      const ranking = await servico(gestor)();
      expect(ranking.currentUser).toBeNull();
      expect(ranking.leaderboard.some((e) => e.isCurrentUser)).toBe(false);
      expect(nomes(ranking.leaderboard)).toEqual(
        [
          defaultRankName(7),
          'Raio',
          defaultRankName(12),
          defaultRankName(13),
        ].sort(),
      );
      const json = JSON.stringify(ranking);
      for (const dado of dadosPessoais(ALUNOS))
        expect(json).not.toContain(dado);
    },
  );
});
