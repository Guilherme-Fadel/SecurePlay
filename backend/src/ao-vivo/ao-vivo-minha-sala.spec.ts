import { Role } from '../auth/roles.enum';
import { PROFESSOR, TURMA, montar, salaPronta } from './ao-vivo.fixture';

jest.mock('./ao-vivo-perguntas', () => ({
  carregarPerguntas: jest.fn(),
  aulasComQuiz: jest.fn().mockResolvedValue([]),
  temasDoBanco: jest.fn().mockResolvedValue([]),
}));

describe('AoVivoAlunoService — sala aberta da minha turma (aviso da Home)', () => {
  beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => jest.useRealTimers());

  it('sem sala aberta na turma: null', async () => {
    const ctx = montar();
    ctx.aluno(10);
    await expect(ctx.alunosService.minhaSala(10)).resolves.toEqual({
      sala: null,
    });
  });

  it('sala aberta: aluno da turma vê o código e se já entrou', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx, [10]);
    ctx.aluno(11);
    await expect(ctx.alunosService.minhaSala(10)).resolves.toMatchObject({
      sala: { id: sala.id, codigo: sala.codigo, estou_na_sala: true },
    });
    await expect(ctx.alunosService.minhaSala(11)).resolves.toMatchObject({
      sala: { id: sala.id, estou_na_sala: false },
    });
  });

  it('outra turma, outra escola, inativo ou gestão: null (o código não vaza)', async () => {
    const ctx = montar();
    await salaPronta(ctx, []);
    ctx.aluno(20, { turma: TURMA.id + 1 });
    ctx.aluno(21, { empresa_id: TURMA.empresa_id + 1 });
    ctx.aluno(22, { active: false });
    ctx.aluno(23, { role: Role.TEACHER });
    ctx.aluno(24, { turma: null });
    for (const id of [20, 21, 22, 23, 24])
      await expect(ctx.alunosService.minhaSala(id)).resolves.toEqual({
        sala: null,
      });
  });

  it('aluno tirado da sala pelo professor não vê mais o convite', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx, [10]);
    await ctx.service.remover(PROFESSOR, sala.id, 10);
    await expect(ctx.alunosService.minhaSala(10)).resolves.toEqual({
      sala: null,
    });
  });

  it('sala encerrada: null', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx, [10]);
    await ctx.service.encerrarPelaTurma(PROFESSOR, TURMA.id, sala.id);
    await expect(ctx.alunosService.minhaSala(10)).resolves.toEqual({
      sala: null,
    });
  });
});
