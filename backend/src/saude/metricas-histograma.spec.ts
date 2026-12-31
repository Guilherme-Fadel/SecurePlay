import {
  FAIXAS_MS,
  faixaDe,
  percentil,
  TOTAL_FAIXAS,
} from './metricas-histograma';

describe('histograma de latência', () => {
  it('coloca cada duração na faixa do limite superior', () => {
    expect(faixaDe(0)).toBe(0);
    expect(faixaDe(25)).toBe(FAIXAS_MS.indexOf(25));
    expect(faixaDe(25.1)).toBe(FAIXAS_MS.indexOf(50));
    expect(faixaDe(399)).toBe(FAIXAS_MS.indexOf(400));
    expect(faixaDe(30_000)).toBe(FAIXAS_MS.length - 1);
    expect(faixaDe(99_999)).toBe(FAIXAS_MS.length);
    expect(faixaDe(Number.NaN)).toBe(0);
    expect(faixaDe(-5)).toBe(0);
  });

  it('sem amostras não inventa percentil', () => {
    expect(percentil(new Array<number>(TOTAL_FAIXAS).fill(0), 0.5)).toBeNull();
  });

  it('interpola dentro da faixa', () => {
    const contagens = new Array<number>(TOTAL_FAIXAS).fill(0);
    contagens[faixaDe(100)] = 100; // 75 a 100 ms
    expect(percentil(contagens, 0.5)).toBe(88);
    expect(percentil(contagens, 0.99)).toBe(100);
    expect(percentil(contagens, 0.01)).toBe(75);
  });

  it('p50, p95 e p99 seguem a distribuição', () => {
    const contagens = new Array<number>(TOTAL_FAIXAS).fill(0);
    contagens[faixaDe(25)] = 90; // até 25 ms
    contagens[faixaDe(700)] = 9; // 600 a 800 ms
    contagens[faixaDe(6000)] = 1; // 5000 a 6400 ms
    const p50 = percentil(contagens, 0.5)!;
    const p95 = percentil(contagens, 0.95)!;
    const p99 = percentil(contagens, 0.99)!;
    expect(p50).toBeLessThanOrEqual(25);
    expect(p95).toBeGreaterThan(600);
    expect(p95).toBeLessThanOrEqual(800);
    expect(p99).toBe(800);
    expect(percentil(contagens, 1)).toBe(6400);
  });

  it('nunca passa da maior duração medida', () => {
    const contagens = new Array<number>(TOTAL_FAIXAS).fill(0);
    contagens[faixaDe(5100)] = 1;
    expect(percentil(contagens, 0.95)).toBe(6400);
    expect(percentil(contagens, 0.95, 5100)).toBe(5100);
    contagens.fill(0);
    contagens[TOTAL_FAIXAS - 1] = 1;
    expect(percentil(contagens, 0.95, 42_000)).toBe(42_000);
  });

  it('na faixa aberta devolve o limite inferior', () => {
    const contagens = new Array<number>(TOTAL_FAIXAS).fill(0);
    contagens[TOTAL_FAIXAS - 1] = 3;
    expect(percentil(contagens, 0.5)).toBe(FAIXAS_MS[FAIXAS_MS.length - 1]);
  });
});
