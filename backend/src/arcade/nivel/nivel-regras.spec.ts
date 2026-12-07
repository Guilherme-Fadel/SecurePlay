import {
  EstadoNivel,
  PartidaConcluida,
  aplicarPartida,
  dificuldadeDaPartida,
  historicoValido,
  nivelInicial,
  rotuloDoNivel,
  tetoDaFaixa,
  travaDoJogo,
} from './nivel-regras';

let proximaRun = 1;
function partida(
  acerto: number,
  extra: Partial<PartidaConcluida> = {},
): PartidaConcluida {
  return {
    run: proximaRun++,
    acerto,
    nivel: 2,
    faixa: '9-10',
    travado: false,
    ...extra,
  };
}

/** Joga em sequência no nível atual do aluno e devolve o estado final. */
function jogar(
  acertos: number[],
  inicio: EstadoNivel | null = null,
  extra: Partial<PartidaConcluida> = {},
) {
  let estado = inicio;
  const subidas: boolean[] = [];
  for (const acerto of acertos) {
    const nivel = estado?.nivel ?? nivelInicial(extra.faixa ?? '9-10');
    const resultado = aplicarPartida(
      estado,
      partida(acerto, { nivel, ...extra }),
    );
    estado = resultado.estado;
    subidas.push(resultado.subiu);
  }
  return { estado: estado!, subidas };
}

describe('nível adaptativo — regras', () => {
  it('começa no fácil (6 a 8) ou no médio (9 a 10) e tem teto por faixa', () => {
    expect(nivelInicial('6-8')).toBe(1);
    expect(nivelInicial('9-10')).toBe(2);
    expect(tetoDaFaixa('6-8')).toBe(2);
    expect(tetoDaFaixa('9-10')).toBe(3);
    expect(rotuloDoNivel(2)).toBe('Nível 2 · Médio');
  });

  it('só muda depois de 3 partidas no nível atual', () => {
    const duas = jogar([100, 100]);
    expect(duas.estado.nivel).toBe(2);
    const tres = jogar([100, 100, 100]);
    expect(tres.estado.nivel).toBe(3);
    expect(tres.subidas).toEqual([false, false, true]);
  });

  it('sobe com média ≥ 80%, desce com ≤ 40%, mantém no meio', () => {
    expect(jogar([80, 80, 80]).estado.nivel).toBe(3);
    expect(jogar([79, 79, 79]).estado.nivel).toBe(2);
    expect(jogar([41, 41, 41]).estado.nivel).toBe(2);
    expect(jogar([40, 40, 40]).estado.nivel).toBe(1);
  });

  it('muda no máximo 1 nível por partida e espera 3 partidas no nível novo', () => {
    const { estado, subidas } = jogar([0, 0, 0, 0, 0, 0]);
    expect(subidas.every((subiu) => !subiu)).toBe(true);
    // Desce do 2 para o 1 na 3ª; no 1 não há para onde descer.
    expect(estado.nivel).toBe(1);
    const sobe = jogar([100, 100, 100, 100, 100], estado);
    // No nível 1 a média das últimas 5 inclui os zeros: só sobe quando passa de 80%.
    expect(sobe.estado.nivel).toBe(2);
    expect(sobe.subidas.filter(Boolean)).toHaveLength(1);
  });

  it('9 a 10 anos para no Difícil; descer marca só `desceu` (nada de subida)', () => {
    const topo = jogar([100, 100, 100, 100, 100, 100, 100, 100]);
    expect(topo.estado.nivel).toBe(3);
    expect(topo.subidas.filter(Boolean)).toHaveLength(1);
    const base = jogar([10, 10]).estado;
    const desce = aplicarPartida(base, partida(10, { nivel: 2 }));
    expect(desce.estado.nivel).toBe(1);
    expect(desce.anterior).toBe(2);
    expect(desce.desceu).toBe(true);
    expect(desce.subiu).toBe(false);
  });

  it('travado também não desce com acerto baixo', () => {
    const { estado } = jogar([0, 0, 0, 0], null, { travado: true, nivel: 1 });
    expect(estado.nivel).toBe(2);
  });

  it('considera só as últimas 5 partidas', () => {
    const { estado } = jogar([0, 0, 100, 100, 100, 100, 100]);
    expect(estado.historico).toHaveLength(5);
    expect(estado.historico.every((item) => item.acerto === 100)).toBe(true);
  });

  it('faixa 6 a 8 nunca passa do nível 2', () => {
    const { estado } = jogar([100, 100, 100, 100, 100, 100, 100], null, {
      faixa: '6-8',
    });
    expect(estado.nivel).toBe(2);
    // Aluno que estava no 3 e mudou para turma de 6 a 8 volta ao teto.
    const resultado = aplicarPartida(
      { nivel: 3, historico: [] },
      partida(50, { faixa: '6-8', nivel: 2 }),
    );
    expect(resultado.estado.nivel).toBe(2);
    expect(resultado.estado.historico[0].nivel).toBe(2);
  });

  it('travado: registra a partida, mas o nível do aluno não muda', () => {
    const { estado, subidas } = jogar([100, 100, 100, 100], null, {
      travado: true,
      nivel: 3,
    });
    expect(estado.nivel).toBe(2);
    expect(estado.historico.map((item) => item.nivel)).toEqual([3, 3, 3, 3]);
    expect(subidas.some(Boolean)).toBe(false);
  });

  it('é idempotente: a mesma partida não entra duas vezes', () => {
    const base = jogar([100, 100]).estado;
    const mesma = partida(100);
    const primeira = aplicarPartida(base, mesma);
    expect(primeira.estado.nivel).toBe(3);
    const repetida = aplicarPartida(primeira.estado, mesma);
    expect(repetida.repetida).toBe(true);
    expect(repetida.subiu).toBe(false);
    expect(repetida.estado).toEqual(primeira.estado);
  });

  it('acerto fora de 0 a 100 é limitado', () => {
    const resultado = aplicarPartida(null, partida(250));
    expect(resultado.estado.historico[0].acerto).toBe(100);
    expect(
      aplicarPartida(null, partida(Number.NaN)).estado.historico[0].acerto,
    ).toBe(0);
  });

  it('trava por jogo vale mais que a geral; nível sempre dentro da faixa', () => {
    const travas = { nivel_jogos: 1, niveis_jogos: { termotech: 3 } };
    expect(travaDoJogo(travas, 'termotech')).toBe(3);
    expect(travaDoJogo(travas, 'quiz-relampago')).toBe(1);
    expect(travaDoJogo(null, 'quiz-relampago')).toBeNull();
    expect(travaDoJogo({ nivel_jogos: 7, niveis_jogos: null }, 'x')).toBeNull();
    expect(dificuldadeDaPartida(null, '6-8', null)).toEqual({
      nivel: 1,
      faixa: '6-8',
      travado: false,
    });
    expect(dificuldadeDaPartida(1, '6-8', 3)).toEqual({
      nivel: 2,
      faixa: '6-8',
      travado: true,
    });
    expect(dificuldadeDaPartida(3, '9-10', null).nivel).toBe(3);
  });

  it('histórico malformado do banco é descartado', () => {
    expect(
      historicoValido([
        { run: 1, acerto: 50, nivel: 2 },
        { run: 'x', acerto: 50, nivel: 2 },
        { run: 2, acerto: 50, nivel: 9 },
        null,
      ]),
    ).toEqual([{ run: 1, acerto: 50, nivel: 2 }]);
    expect(historicoValido('lixo')).toEqual([]);
  });
});
