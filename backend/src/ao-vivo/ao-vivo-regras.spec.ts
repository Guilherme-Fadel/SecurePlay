import {
  gerarCodigo,
  ordenarPlacar,
  percentualDeAcerto,
  pontuar,
  tempoValido,
} from './ao-vivo-regras';

describe('regras do modo ao vivo', () => {
  it('acerto vale 1000 × fator de tempo, nunca menos de 500', () => {
    expect(pontuar(true, 0, 20_000)).toBe(1000);
    expect(pontuar(true, 5_000, 20_000)).toBe(875);
    expect(pontuar(true, 10_000, 20_000)).toBe(750);
    expect(pontuar(true, 20_000, 20_000)).toBe(500);
    expect(pontuar(true, 9_999, 10_000)).toBe(500);
  });

  it('erro, resposta fora do tempo ou tempo inválido valem 0', () => {
    expect(pontuar(false, 0, 20_000)).toBe(0);
    expect(pontuar(true, 20_001, 20_000)).toBe(0);
    expect(pontuar(true, 0, 0)).toBe(0);
    expect(pontuar(true, -50, 20_000)).toBe(1000);
  });

  it('código tem sempre 6 dígitos (inclusive com zeros à esquerda)', () => {
    for (let i = 0; i < 200; i++) expect(gerarCodigo()).toMatch(/^\d{6}$/);
  });

  it('só 10, 20 ou 30 segundos por pergunta', () => {
    expect([10, 20, 30].every(tempoValido)).toBe(true);
    expect([0, 15, 60, '20', null].some(tempoValido)).toBe(false);
  });

  it('placar: pontos, depois acertos, depois ordem de entrada; empate divide a posição', () => {
    const placar = ordenarPlacar([
      { usuarioId: 1, apelido: 'A', pontos: 900, acertos: 1, entrada: 1 },
      { usuarioId: 2, apelido: 'B', pontos: 1800, acertos: 2, entrada: 2 },
      { usuarioId: 3, apelido: 'C', pontos: 900, acertos: 1, entrada: 3 },
      { usuarioId: 4, apelido: 'D', pontos: 0, acertos: 0, entrada: 4 },
    ]);
    expect(placar.map((l) => [l.apelido, l.posicao])).toEqual([
      ['B', 1],
      ['A', 2],
      ['C', 2],
      ['D', 4],
    ]);
  });

  it('percentual de acerto inteiro e 0 sem respostas', () => {
    expect(percentualDeAcerto(2, 3)).toBe(67);
    expect(percentualDeAcerto(0, 0)).toBe(0);
  });
});
