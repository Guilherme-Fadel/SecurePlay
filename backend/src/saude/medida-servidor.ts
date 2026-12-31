import { readFile } from 'node:fs/promises';

/** Idas medidas por dependência: a menor tira da conta a espera por CPU do servidor. */
const IDAS = 3;

/** Menor tempo (ms) de ida e volta de uma operação mínima; null se falhar. */
export async function menorIdaEVolta(
  operacao: () => Promise<unknown>,
): Promise<number | null> {
  let menor = Infinity;
  try {
    for (let i = 0; i < IDAS; i++) {
      const inicio = performance.now();
      await operacao();
      menor = Math.min(menor, performance.now() - inicio);
    }
  } catch {
    return null;
  }
  return Math.max(1, Math.round(menor));
}

/** % dos períodos com atividade em que o plano segurou a CPU (cpu.stat do cgroup). */
export function percentualCpuSegurada(conteudo: string): number | null {
  const campo = (nome: string) =>
    Number(new RegExp(`^${nome} (\\d+)$`, 'm').exec(conteudo)?.[1] ?? NaN);
  const periodos = campo('nr_periods');
  const segurados = campo('nr_throttled');
  if (!(periodos > 0) || !Number.isFinite(segurados)) return null;
  return Math.round((segurados / periodos) * 100);
}

/** cgroup v2 e v1; null quando o ambiente não expõe o arquivo. */
export async function lerCpuSegurada(): Promise<number | null> {
  for (const caminho of [
    '/sys/fs/cgroup/cpu.stat',
    '/sys/fs/cgroup/cpu/cpu.stat',
  ]) {
    try {
      const valor = percentualCpuSegurada(await readFile(caminho, 'utf8'));
      if (valor !== null) return valor;
    } catch {
      // Tenta o próximo caminho.
    }
  }
  return null;
}
