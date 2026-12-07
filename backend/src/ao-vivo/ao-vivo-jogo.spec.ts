import { AoVivoErro, SALA_NAO_ENCONTRADA } from './ao-vivo-erros';
import {
  PERGUNTAS,
  PROFESSOR,
  OUTRO_PROFESSOR,
  TURMA,
  montar,
  salaPronta,
  ultimaDoAluno,
} from './ao-vivo.fixture';
import type { VisaoProfessor } from './ao-vivo.visoes';
import type { SalaEstado } from './ao-vivo.tipos';

jest.mock('./ao-vivo-perguntas', () => ({
  carregarPerguntas: jest.fn(),
  aulasComQuiz: jest.fn().mockResolvedValue([]),
  temasDoBanco: jest.fn().mockResolvedValue([]),
}));

describe('AoVivoService — perguntas, respostas e pontos', () => {
  beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => jest.useRealTimers());

  it('a resposta certa não sai do servidor antes de a pergunta fechar', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    ctx.emitidos.length = 0;
    const visao = await ctx.service.comandar(PROFESSOR, sala.id, 'iniciar');
    await ctx.alunosService.responder(10, sala.id, 0, 0);
    const abertos = [visao, ...ctx.emitidos.map((e) => e.visao)];
    for (const enviado of abertos) {
      const texto = JSON.stringify(enviado);
      expect(texto).not.toContain('correta');
      expect(texto).not.toContain('acertei');
    }
    expect(visao.pergunta).toEqual({
      indice: 0,
      texto: PERGUNTAS[0].texto,
      alternativas: PERGUNTAS[0].alternativas,
    });
    const fechada = await ctx.service.comandar(PROFESSOR, sala.id, 'fechar');
    expect(fechada.resultado).toMatchObject({
      correta: 1,
      distribuicao: [1, 0, 0],
      respostas: 1,
    });
    expect(ultimaDoAluno(ctx, 10).resultado).toMatchObject({
      correta: 1,
      acertei: false,
      pontos: 0,
    });
  });

  it('pontua com o relógio do servidor: 1000 na hora, 750 na metade, mínimo 500', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx, [10, 11, 12]);
    await ctx.service.comandar(PROFESSOR, sala.id, 'iniciar');
    await ctx.alunosService.responder(10, sala.id, 0, 1);
    jest.setSystemTime(1_000_000 + 10_000);
    await ctx.alunosService.responder(11, sala.id, 0, 1);
    jest.setSystemTime(1_000_000 + 20_000);
    await ctx.alunosService.responder(12, sala.id, 0, 1);
    const salva = await ctx.store.ler(sala.id);
    expect(salva!.placar).toMatchObject({
      '10': { pontos: 1000, acertos: 1 },
      '11': { pontos: 750, acertos: 1 },
      '12': { pontos: 500, acertos: 1 },
    });
    // Todos responderam: fechou sozinha.
    expect(salva!.fase).toBe('resultado');
  });

  it('uma resposta por aluno por pergunta; a segunda é recusada e não muda nada', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    await ctx.service.comandar(PROFESSOR, sala.id, 'iniciar');
    await ctx.alunosService.responder(10, sala.id, 0, 0);
    await expect(
      ctx.alunosService.responder(10, sala.id, 0, 1),
    ).rejects.toThrow('já respondeu');
    expect(await ctx.store.respostas(sala.id, 0)).toEqual([
      { usuarioId: 10, alternativa: 0, decorridoMs: 0 },
    ]);
  });

  it('recusa alternativa fora da pergunta, pergunta antiga e aluno que não entrou', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    await ctx.service.comandar(PROFESSOR, sala.id, 'iniciar');
    await expect(
      ctx.alunosService.responder(10, sala.id, 0, 3),
    ).rejects.toThrow('Alternativa inválida');
    await expect(
      ctx.alunosService.responder(10, sala.id, 1, 0),
    ).rejects.toThrow('já fechou');
    await expect(
      ctx.alunosService.responder(99, sala.id, 0, 0),
    ).rejects.toThrow(SALA_NAO_ENCONTRADA);
  });

  it('aluno que saiu da turma ou foi desativado no meio da sala não responde mais', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    await ctx.service.comandar(PROFESSOR, sala.id, 'iniciar');
    ctx.alunos.get(10)!.turma = 99;
    ctx.alunos.get(11)!.active = false;
    await expect(
      ctx.alunosService.responder(10, sala.id, 0, 1),
    ).rejects.toThrow(SALA_NAO_ENCONTRADA);
    await expect(
      ctx.alunosService.responder(11, sala.id, 0, 1),
    ).rejects.toThrow(SALA_NAO_ENCONTRADA);
    expect(await ctx.store.respostas(sala.id, 0)).toEqual([]);
  });

  it('o tempo acaba no servidor: fecha sozinha e resposta atrasada é recusada', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    await ctx.service.comandar(PROFESSOR, sala.id, 'iniciar');
    await ctx.alunosService.responder(10, sala.id, 0, 1);
    await jest.advanceTimersByTimeAsync(20_100);
    const salva = await ctx.store.ler(sala.id);
    expect(salva!.fase).toBe('resultado');
    expect(salva!.placar['11']).toMatchObject({ pontos: 0, respondidas: 0 });
    await expect(
      ctx.alunosService.responder(11, sala.id, 0, 1),
    ).rejects.toThrow('já fechou');
  });

  it('professor desconectado pausa a sala; o tempo da pausa não conta', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    await ctx.service.comandar(PROFESSOR, sala.id, 'iniciar');
    jest.setSystemTime(1_000_000 + 5_000);
    await ctx.service.pausar(sala.id);
    expect(await ctx.store.ler(sala.id)).toMatchObject({
      pausada: true,
      restanteMs: 15_000,
    });
    await expect(
      ctx.alunosService.responder(10, sala.id, 0, 1),
    ).rejects.toThrow('já fechou');
    await jest.advanceTimersByTimeAsync(60_000);
    expect((await ctx.store.ler(sala.id))!.fase).toBe('pergunta');
    const retomada = await ctx.service.apresentar(PROFESSOR, sala.id);
    expect(retomada.sala).toMatchObject({ pausada: false, fase: 'pergunta' });
    await ctx.alunosService.responder(10, sala.id, 0, 1);
    // 5 s de 20 s decorridos antes da pausa: 1000 × (1 − 0,25 / 2) = 875.
    expect((await ctx.store.ler(sala.id))!.placar).toBeDefined();
    await ctx.service.comandar(PROFESSOR, sala.id, 'fechar');
    expect((await ctx.store.ler(sala.id))!.placar['10'].pontos).toBe(875);
  });

  it('fluxo completo: placar top 5 com apelidos, próxima, encerrar grava uma vez', async () => {
    const ctx = montar();
    const alunos = [10, 11, 12, 13, 14, 15];
    const sala = await salaPronta(ctx, alunos);
    await ctx.service.comandar(PROFESSOR, sala.id, 'iniciar');
    for (const id of alunos)
      await ctx.alunosService.responder(id, sala.id, 0, id === 15 ? 0 : 1);
    const placar = await ctx.service.comandar(PROFESSOR, sala.id, 'placar');
    expect(placar.placar).toHaveLength(5);
    expect(placar.placar.map((l) => l.apelido)).not.toContain('Heroi15');
    expect(JSON.stringify(placar)).not.toMatch(/"name"/);
    const segunda = await ctx.service.comandar(PROFESSOR, sala.id, 'proxima');
    expect(segunda.sala).toMatchObject({ indice: 1, ultima: true });
    await expect(
      ctx.service.comandar(PROFESSOR, sala.id, 'proxima'),
    ).rejects.toThrow(AoVivoErro);
    const fim = await ctx.service.comandar(PROFESSOR, sala.id, 'encerrar');
    expect(fim.sala.fase).toBe('encerrada');
    expect(ctx.registro.gravar).toHaveBeenCalledTimes(1);
    const [salaGravada, placarFinal] = ctx.registro.gravar.mock.calls[0] as [
      SalaEstado,
      unknown[],
    ];
    expect(salaGravada.fechadas).toHaveLength(2);
    expect(placarFinal).toHaveLength(6);
    // Encerrar de novo não grava outra vez; o código deixa de valer.
    await ctx.service.comandar(PROFESSOR, sala.id, 'encerrar');
    expect(ctx.registro.gravar).toHaveBeenCalledTimes(1);
    ctx.aluno(16);
    await expect(ctx.alunosService.entrar(16, sala.codigo)).rejects.toThrow(
      SALA_NAO_ENCONTRADA,
    );
    expect(await ctx.store.salaDaTurma(TURMA.id)).toBeNull();
    // Cada aluno vê só a própria posição e pontos.
    const minha = ultimaDoAluno(ctx, 15);
    expect(minha.eu).toMatchObject({ posicao: 6, participantes: 6 });
    expect(JSON.stringify(minha)).not.toContain('Heroi10');
  });

  it('sala encerrada sem nenhuma pergunta fechada não grava relatório', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    await ctx.service.comandar(PROFESSOR, sala.id, 'encerrar');
    expect(ctx.registro.gravar).not.toHaveBeenCalled();
  });

  it('professor fora do escopo não apresenta nem comanda a sala', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    await expect(
      ctx.service.apresentar(OUTRO_PROFESSOR, sala.id),
    ).rejects.toBeInstanceOf(AoVivoErro);
    await expect(
      ctx.service.comandar(OUTRO_PROFESSOR, sala.id, 'iniciar'),
    ).rejects.toBeInstanceOf(AoVivoErro);
    await expect(
      ctx.service.remover(OUTRO_PROFESSOR, sala.id, 10),
    ).rejects.toBeInstanceOf(AoVivoErro);
  });

  it('iniciar exige ao menos um aluno', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx, []);
    await expect(
      ctx.service.comandar(PROFESSOR, sala.id, 'iniciar'),
    ).rejects.toThrow('pelo menos um aluno');
  });

  it('removido no meio da pergunta sai do placar e não conta na distribuição', async () => {
    const ctx = montar();
    const sala = await salaPronta(ctx);
    await ctx.service.comandar(PROFESSOR, sala.id, 'iniciar');
    await ctx.alunosService.responder(10, sala.id, 0, 1);
    await ctx.service.remover(PROFESSOR, sala.id, 10);
    const visao: VisaoProfessor = await ctx.service.comandar(
      PROFESSOR,
      sala.id,
      'fechar',
    );
    expect(visao.resultado).toMatchObject({
      distribuicao: [0, 0, 0],
      respostas: 0,
    });
    expect(visao.participantes.map((p) => p.id)).toEqual([11]);
  });
});
