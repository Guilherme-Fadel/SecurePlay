/**
 * Histograma de latência por faixas fixas (limite superior de cada faixa, em
 * ms). A última faixa é aberta. Percentis são aproximados por interpolação
 * linear dentro da faixa: bom o bastante para ver tendência sem guardar cada
 * medida.
 */
export const FAIXAS_MS = [
  5, 10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1250,
  1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 15000, 30000,
] as const;
export const TOTAL_FAIXAS = FAIXAS_MS.length + 1;

export function faixaDe(ms: number): number {
  const valor = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const indice = FAIXAS_MS.findIndex((limite) => valor <= limite);
  return indice === -1 ? FAIXAS_MS.length : indice;
}

/**
 * Percentil `p` (0 a 1) a partir das contagens por faixa; null sem amostras. `maximo`
 * é a maior duração medida: o percentil nunca passa dela (o limite da faixa pode passar).
 * Na faixa aberta devolve o limite inferior dela (o valor real é maior).
 */
export function percentil(
  contagens: number[],
  p: number,
  maximo?: number | null,
): number | null {
  const total = contagens.reduce((soma, n) => soma + n, 0);
  if (total <= 0) return null;
  const alvo = Math.max(1, Math.ceil(p * total));
  let acumulado = 0;
  for (let i = 0; i < TOTAL_FAIXAS; i++) {
    const n = contagens[i] ?? 0;
    if (n > 0 && acumulado + n >= alvo) {
      const inferior = i === 0 ? 0 : FAIXAS_MS[i - 1];
      const superior = FAIXAS_MS[i];
      if (superior === undefined) return maximo ?? inferior;
      const valor = Math.round(
        inferior + ((superior - inferior) * (alvo - acumulado)) / n,
      );
      return maximo ? Math.min(valor, maximo) : valor;
    }
    acumulado += n;
  }
  return FAIXAS_MS[FAIXAS_MS.length - 1];
}
