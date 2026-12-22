import { Role } from '../auth/roles.enum';
import { Turma } from '../turma/entities/turma.entity';
import { TurmaProfessor } from '../turma/entities/turma-professor.entity';
import { TurmaAcessoService } from '../turma/turma-acesso.service';
import {
  SALA_DO_PROFESSOR_NAO_ENCONTRADA,
  SALA_NAO_ENCONTRADA,
} from './ao-vivo-erros';
import { TURMA, montar, salaPronta, type Contexto } from './ao-vivo.fixture';

jest.mock('./ao-vivo-perguntas', () => ({
  carregarPerguntas: jest.fn(),
  aulasComQuiz: jest.fn().mockResolvedValue([]),
  temasDoBanco: jest.fn().mockResolvedValue([]),
}));

const SUPORTE = 90;
const COORDENACAO = 91;

/**
 * A7 nos eventos do Socket.IO: a varredura de rotas (papeis-finos.roles.spec)
 * só lê controladores HTTP, e o RolesGuard não vê método HTTP no socket. Aqui o
 * escopo real (`TurmaAcessoService`) decide os comandos do professor e a
 * entrada de aluno: o suporte não apresenta, não comanda, não remove e não
 * entra; a coordenação da escola conduz a sala (pedagógico).
 */
function comEscopoReal(ctx: Contexto) {
  const atores = new Map([
    [SUPORTE, { id: SUPORTE, role: Role.SUPPORT, empresa_id: null }],
    [
      COORDENACAO,
      { id: COORDENACAO, role: Role.COORDINATOR, empresa_id: TURMA.empresa_id },
    ],
  ]);
  const manager = {
    getRepository: (entidade: unknown) =>
      entidade === Turma
        ? { findOne: () => Promise.resolve(TURMA) }
        : entidade === TurmaProfessor
          ? { exists: () => Promise.resolve(false) }
          : undefined,
  };
  const real = new TurmaAcessoService({ manager } as never);
  ctx.acesso.carregarAtor.mockImplementation((id: number) =>
    Promise.resolve(atores.get(id) as never),
  );
  ctx.acesso.assertPodeEditarJornada.mockImplementation(
    (ator: never, turmaId: number) =>
      real.assertPodeEditarJornada(ator, turmaId),
  );
}

describe('A7: papéis novos no modo ao vivo (Socket.IO)', () => {
  beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => jest.useRealTimers());

  it('suporte não apresenta, não comanda nem remove participante', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    comEscopoReal(ctx);
    await expect(ctx.service.apresentar(SUPORTE, sala.id)).rejects.toThrow(
      SALA_DO_PROFESSOR_NAO_ENCONTRADA,
    );
    await expect(
      ctx.service.comandar(SUPORTE, sala.id, 'encerrar'),
    ).rejects.toThrow(SALA_DO_PROFESSOR_NAO_ENCONTRADA);
    await expect(ctx.service.remover(SUPORTE, sala.id, 10)).rejects.toThrow(
      SALA_DO_PROFESSOR_NAO_ENCONTRADA,
    );
    expect((await ctx.store.ler(sala.id))?.fase).not.toBe('encerrada');
  });

  it('suporte e coordenação não entram na sala como aluno', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    ctx.aluno(SUPORTE, { role: Role.SUPPORT });
    ctx.aluno(COORDENACAO, { role: Role.COORDINATOR });
    for (const id of [SUPORTE, COORDENACAO])
      await expect(ctx.alunosService.entrar(id, sala.codigo)).rejects.toThrow(
        SALA_NAO_ENCONTRADA,
      );
  });

  it('coordenação da escola conduz a sala', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    comEscopoReal(ctx);
    await expect(
      ctx.service.apresentar(COORDENACAO, sala.id),
    ).resolves.toMatchObject({ sala: { id: sala.id, fase: 'lobby' } });
  });
});
