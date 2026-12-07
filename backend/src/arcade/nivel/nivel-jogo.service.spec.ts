import { EntityManager } from 'typeorm';
import { NivelJogoService } from './nivel-jogo.service';
import { ArcadeNivelAluno } from '../entities/arcade-nivel-aluno.entity';
import { ArcadeRun } from '../entities/arcade-run.entity';
import { TurmaAluno } from '../../turma/entities/turma-aluno.entity';

/** Banco falso: turma do aluno (linha crua) e a tabela arcade_nivel_aluno em memória. */
function banco(turma: Record<string, unknown> | undefined) {
  const niveis: ArcadeNivelAluno[] = [];
  interface Builder {
    innerJoin: jest.Mock<Builder, unknown[]>;
    select: jest.Mock<Builder, unknown[]>;
    addSelect: jest.Mock<Builder, unknown[]>;
    where: jest.Mock<Builder, unknown[]>;
    getRawOne: jest.Mock<Promise<unknown>, []>;
  }
  const builder: Builder = {
    innerJoin: jest.fn((): Builder => builder),
    select: jest.fn((): Builder => builder),
    addSelect: jest.fn((): Builder => builder),
    where: jest.fn((): Builder => builder),
    getRawOne: jest.fn(() => Promise.resolve(turma)),
  };
  const nivelRepo = {
    find: jest.fn(({ where }: { where: { usuario_id: number } }) =>
      Promise.resolve(niveis.filter((n) => n.usuario_id === where.usuario_id)),
    ),
    findOneBy: jest.fn((where: { usuario_id: number; game_key: string }) =>
      Promise.resolve(
        niveis.find(
          (n) =>
            n.usuario_id === where.usuario_id && n.game_key === where.game_key,
        ) ?? null,
      ),
    ),
    save: jest.fn((linha: ArcadeNivelAluno) => {
      const existente = niveis.find(
        (n) =>
          n.usuario_id === linha.usuario_id && n.game_key === linha.game_key,
      );
      if (existente) Object.assign(existente, linha);
      else niveis.push({ ...linha });
      return Promise.resolve(linha);
    }),
  };
  const manager = {
    getRepository: (entidade: unknown) => {
      if (entidade === TurmaAluno) return { createQueryBuilder: () => builder };
      if (entidade === ArcadeNivelAluno) return nivelRepo;
      throw new Error('repositório inesperado');
    },
  } as unknown as EntityManager;
  const service = new NivelJogoService({ manager } as never);
  return { service, manager, niveis, nivelRepo, builder };
}

function run(id: number, extra: Partial<ArcadeRun> = {}): ArcadeRun {
  return {
    id,
    usuario_id: 7,
    slug: 'quiz-relampago',
    dificuldade: { nivel: 2, faixa: '9-10', travado: false },
    ...extra,
  } as ArcadeRun;
}

describe('NivelJogoService', () => {
  it('aluno sem turma: 9 a 10 anos, nível médio, sem trava', async () => {
    const { service } = banco(undefined);
    expect(await service.dificuldade(7, 'quiz-relampago')).toEqual({
      nivel: 2,
      faixa: '9-10',
      travado: false,
    });
  });

  it('usa faixa e travas da turma ativa (JSON em texto ou objeto)', async () => {
    const { service, builder } = banco({
      faixa_etaria: '6-8',
      nivel_jogos: null,
      niveis_jogos: '{"termotech":3,"lixo":9}',
    });
    const mapa = await service.dificuldades(7, ['quiz-relampago', 'termotech']);
    expect(mapa.get('quiz-relampago')).toEqual({
      nivel: 1,
      faixa: '6-8',
      travado: false,
    });
    // Trava no Difícil em turma de 6 a 8 cai para o teto (Médio).
    expect(mapa.get('termotech')).toEqual({
      nivel: 2,
      faixa: '6-8',
      travado: true,
    });
    // Turma ativa e da mesma escola do aluno.
    expect(builder.innerJoin).toHaveBeenCalledWith(
      expect.anything(),
      't',
      expect.stringContaining('t.ativa'),
      { ativa: true },
    );
    expect(builder.innerJoin).toHaveBeenCalledWith(
      expect.anything(),
      'u',
      expect.stringContaining('u.empresa_id = t.empresa_id'),
    );
  });

  it('registra a partida, sobe depois de 3 boas e é idempotente', async () => {
    const { service, manager, niveis, nivelRepo } = banco(undefined);
    await service.registrar(manager, run(1), 90);
    await service.registrar(manager, run(2), 90);
    const terceira = await service.registrar(manager, run(3), 90);
    expect(terceira).toEqual({ nivel: 3, anterior: 2, subiu: true });
    expect(niveis[0]).toMatchObject({ nivel: 3, game_key: 'quiz-relampago' });
    const saves = nivelRepo.save.mock.calls.length;
    const repetida = await service.registrar(manager, run(3), 90);
    expect(repetida).toEqual({ nivel: 3, anterior: 3, subiu: false });
    expect(nivelRepo.save).toHaveBeenCalledTimes(saves);
    expect(niveis[0].historico).toHaveLength(3);
  });

  it('partida travada entra no histórico sem mudar o nível', async () => {
    const { service, manager, niveis } = banco(undefined);
    const travada = {
      nivel: 1 as const,
      faixa: '9-10' as const,
      travado: true,
    };
    for (const id of [1, 2, 3, 4])
      await service.registrar(manager, run(id, { dificuldade: travada }), 100);
    expect(niveis[0].nivel).toBe(2);
    expect(niveis[0].historico.map((p) => p.nivel)).toEqual([1, 1, 1, 1]);
  });

  it('partida antiga (sem dificuldade gravada) usa o nível atual do servidor', async () => {
    const { service, manager, niveis } = banco({
      faixa_etaria: '6-8',
      nivel_jogos: null,
      niveis_jogos: null,
    });
    await service.registrar(manager, run(1, { dificuldade: null }), 50);
    expect(niveis[0]).toMatchObject({
      nivel: 1,
      historico: [{ run: 1, acerto: 50, nivel: 1 }],
    });
  });
});
