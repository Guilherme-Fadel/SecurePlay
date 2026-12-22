import {
  FAIXAS_MS,
  faixaDe,
  percentil,
  TOTAL_FAIXAS,
} from './metricas-histograma';

describe('histograma de latência', () => {
  it('coloca cada duração na faixa do limite superior', () => {
    expect(faixaDe(0)).toBe(0);
    expect(faixaDe(25)).toBe(0);
    expect(faixaDe(25.1)).toBe(1);
    expect(faixaDe(399)).toBe(4);
    expect(faixaDe(6400)).toBe(FAIXAS_MS.length - 1);
    expect(faixaDe(99_999)).toBe(FAIXAS_MS.length);
    expect(faixaDe(Number.NaN)).toBe(0);
    expect(faixaDe(-5)).toBe(0);
  });

  it('sem amostras não inventa percentil', () => {
    expect(percentil(new Array<number>(TOTAL_FAIXAS).fill(0), 0.5)).toBeNull();
  });

  it('interpola dentro da faixa', () => {
    const contagens = new Array<number>(TOTAL_FAIXAS).fill(0);
    contagens[2] = 100; // 50 a 100 ms
    expect(percentil(contagens, 0.5)).toBe(75);
    expect(percentil(contagens, 0.99)).toBe(100);
    expect(percentil(contagens, 0.01)).toBe(51);
  });

  it('p50, p95 e p99 seguem a distribuição', () => {
    const contagens = new Array<number>(TOTAL_FAIXAS).fill(0);
    contagens[0] = 90; // até 25 ms
    contagens[5] = 9; // 400 a 800 ms
    contagens[8] = 1; // 3200 a 6400 ms
    const p50 = percentil(contagens, 0.5)!;
    const p95 = percentil(contagens, 0.95)!;
    const p99 = percentil(contagens, 0.99)!;
    expect(p50).toBeLessThanOrEqual(25);
    expect(p95).toBeGreaterThan(400);
    expect(p95).toBeLessThanOrEqual(800);
    expect(p99).toBe(800);
    expect(percentil(contagens, 1)).toBe(6400);
  });

  it('na faixa aberta devolve o limite inferior', () => {
    const contagens = new Array<number>(TOTAL_FAIXAS).fill(0);
    contagens[TOTAL_FAIXAS - 1] = 3;
    expect(percentil(contagens, 0.5)).toBe(FAIXAS_MS[FAIXAS_MS.length - 1]);
  });
});
