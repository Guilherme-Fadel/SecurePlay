import { ConflictException, NotFoundException } from '@nestjs/common';
import { Role } from '../auth/roles.enum';
import {
  MUITAS_TENTATIVAS,
  SALA_ABERTA_NA_TURMA,
  SALA_CHEIA,
  SALA_NAO_ENCONTRADA,
} from './ao-vivo-erros';
import {
  PROFESSOR,
  OUTRO_PROFESSOR,
  TURMA,
  montar,
  salaPronta,
} from './ao-vivo.fixture';

jest.mock('./ao-vivo-perguntas', () => ({
  carregarPerguntas: jest.fn(),
  aulasComQuiz: jest.fn().mockResolvedValue([]),
  temasDoBanco: jest.fn().mockResolvedValue([]),
}));

describe('AoVivoService — criação e código', () => {
  beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => jest.useRealTimers());

  it('cria a sala com código de 6 dígitos, sala em lobby e sem confiar no corpo para o escopo', async () => {
    const ctx = montar();
    const sala = await ctx.service.criar(PROFESSOR, TURMA.id, {
      fonte: 'aula',
      fonte_id: 9,
    });
    expect(sala.codigo).toMatch(/^\d{6}$/);
    const salva = await ctx.store.ler(sala.id);
    expect(salva).toMatchObject({
      fase: 'lobby',
      turmaId: 4,
      empresaId: 2,
      tempoSegundos: 20,
    });
    expect(ctx.store.ttls.get(sala.id)).toBe(7200);
    await expect(
      ctx.service.criar(OUTRO_PROFESSOR, TURMA.id, {
        fonte: 'aula',
        fonte_id: 9,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('código repetido entre salas abertas é sorteado de novo', async () => {
    const ctx = montar();
    await ctx.store.reservarCodigo('123456', 'outra-sala');
    const regras =
      jest.requireActual<typeof import('./ao-vivo-regras')>('./ao-vivo-regras');
    const espiao = jest
      .spyOn(regras, 'gerarCodigo')
      .mockReturnValueOnce('123456')
      .mockReturnValueOnce('654321');
    const sala = await ctx.service.criar(PROFESSOR, TURMA.id, {
      fonte: 'aula',
      fonte_id: 9,
    });
    expect(sala.codigo).toBe('654321');
    espiao.mockRestore();
  });

  it('uma sala aberta por turma; tempo fora de 10/20/30 é recusado', async () => {
    const ctx = montar();
    await ctx.service.criar(PROFESSOR, TURMA.id, {
      fonte: 'aula',
      fonte_id: 9,
    });
    await expect(
      ctx.service.criar(PROFESSOR, TURMA.id, { fonte: 'aula', fonte_id: 9 }),
    ).rejects.toThrow(SALA_ABERTA_NA_TURMA);
    const outro = montar();
    await expect(
      outro.service.criar(PROFESSOR, TURMA.id, {
        fonte: 'aula',
        fonte_id: 9,
        tempo: 15,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('reserva da turma órfã (sala expirada) não impede abrir outra', async () => {
    const ctx = montar();
    await ctx.store.reservarTurma(TURMA.id, 'sala-que-expirou');
    await expect(
      ctx.service.criar(PROFESSOR, TURMA.id, { fonte: 'aula', fonte_id: 9 }),
    ).resolves.toHaveProperty('codigo');
  });
});

describe('AoVivoService — entrada do aluno', () => {
  beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => jest.useRealTimers());

  it('aluno ativo da turma entra com o apelido; reconectar não ocupa nova vaga', async () => {
    const ctx = montar();
    const sala = await ctx.service.criar(PROFESSOR, TURMA.id, {
      fonte: 'aula',
      fonte_id: 9,
    });
    ctx.aluno(10, { nickname: 'Coruja' });
    const { visao } = await ctx.alunosService.entrar(10, sala.codigo);
    expect(visao).toMatchObject({
      apelido: 'Coruja',
      fase: 'lobby',
      pergunta: null,
    });
    await ctx.alunosService.entrar(10, sala.codigo);
    expect(await ctx.store.participantes(sala.id)).toHaveLength(1);
  });

  it('sem apelido usa o nome padrão do ranking, nunca o nome real', async () => {
    const ctx = montar();
    const sala = await ctx.service.criar(PROFESSOR, TURMA.id, {
      fonte: 'aula',
      fonte_id: 9,
    });
    ctx.aluno(10, { nickname: null });
    const { visao } = await ctx.alunosService.entrar(10, sala.codigo);
    expect(visao.apelido).toMatch(/^Aventureiro [0-9A-F]{4}$/);
  });

  it.each([
    ['de outra turma', { turma: 99 }],
    ['sem turma', { turma: null }],
    ['de outra escola', { empresa_id: 3 }],
    ['inativo', { active: false }],
    ['que não é aluno', { role: Role.TEACHER }],
  ])(
    'aluno %s não entra mesmo com o código (mensagem genérica)',
    async (_rotulo, extra) => {
      const ctx = montar();
      const sala = await ctx.service.criar(PROFESSOR, TURMA.id, {
        fonte: 'aula',
        fonte_id: 9,
      });
      ctx.aluno(10, extra);
      await expect(ctx.alunosService.entrar(10, sala.codigo)).rejects.toThrow(
        SALA_NAO_ENCONTRADA,
      );
      expect(await ctx.store.participantes(sala.id)).toHaveLength(0);
    },
  );

  it.each([['000000'], ['12345'], [123456], ['abcdef'], [null]])(
    'código inexistente ou malformado (%p) recebe a mesma mensagem',
    async (codigo) => {
      const ctx = montar();
      ctx.aluno(10);
      await expect(ctx.alunosService.entrar(10, codigo)).rejects.toThrow(
        SALA_NAO_ENCONTRADA,
      );
    },
  );

  it('limita 10 tentativas de código por minuto por aluno', async () => {
    const ctx = montar();
    ctx.aluno(10);
    for (let i = 0; i < 10; i++)
      await expect(ctx.alunosService.entrar(10, '999999')).rejects.toThrow(
        SALA_NAO_ENCONTRADA,
      );
    await expect(ctx.alunosService.entrar(10, '999999')).rejects.toThrow(
      MUITAS_TENTATIVAS,
    );
  });

  it('teto de 60 participantes', async () => {
    const ctx = montar();
    const sala = await ctx.service.criar(PROFESSOR, TURMA.id, {
      fonte: 'aula',
      fonte_id: 9,
    });
    for (let id = 100; id < 160; id++) {
      ctx.aluno(id);
      await ctx.alunosService.entrar(id, sala.codigo);
    }
    ctx.aluno(500);
    await expect(ctx.alunosService.entrar(500, sala.codigo)).rejects.toThrow(
      SALA_CHEIA,
    );
    expect(await ctx.store.participantes(sala.id)).toHaveLength(60);
  });

  it('removido pelo professor não volta com o código', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    await ctx.service.remover(PROFESSOR, sala.id, 10);
    expect(ctx.emitidos).toContainEqual({ tipo: 'removido', usuarioId: 10 });
    await expect(ctx.alunosService.entrar(10, sala.codigo)).rejects.toThrow(
      SALA_NAO_ENCONTRADA,
    );
  });
});
