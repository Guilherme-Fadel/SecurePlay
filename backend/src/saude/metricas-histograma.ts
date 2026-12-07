/**
 * Histograma de latência por faixas fixas (limite superior de cada faixa, em
 * ms). A última faixa é aberta. Percentis são aproximados por interpolação
 * linear dentro da faixa: bom o bastante para ver tendência sem guardar cada
 * medida.
 */
export const FAIXAS_MS = [
  25, 50, 100, 200, 400, 800, 1600, 3200, 6400,
] as const;
export const TOTAL_FAIXAS = FAIXAS_MS.length + 1;

export function faixaDe(ms: number): number {
  const valor = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const indice = FAIXAS_MS.findIndex((limite) => valor <= limite);
  return indice === -1 ? FAIXAS_MS.length : indice;
}

/**
 * Percentil `p` (0 a 1) a partir das contagens por faixa; null sem amostras.
 * Na faixa aberta devolve o limite inferior dela (o valor real é maior).
 */
export function percentil(contagens: number[], p: number): number | null {
  const total = contagens.reduce((soma, n) => soma + n, 0);
  if (total <= 0) return null;
  const alvo = Math.max(1, Math.ceil(p * total));
  let acumulado = 0;
  for (let i = 0; i < TOTAL_FAIXAS; i++) {
    const n = contagens[i] ?? 0;
    if (n > 0 && acumulado + n >= alvo) {
      const inferior = i === 0 ? 0 : FAIXAS_MS[i - 1];
      const superior = FAIXAS_MS[i];
      if (superior === undefined) return inferior;
      return Math.round(
        inferior + ((superior - inferior) * (alvo - acumulado)) / n,
      );
    }
    acumulado += n;
  }
  return FAIXAS_MS[FAIXAS_MS.length - 1];
}
