import type { Comparacao } from '@/services/adminPainel';

export const numero = (value: number) => value.toLocaleString('pt-BR');

export const percentual = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 100) : 0);

/** Variação contra o período anterior, em texto curto e com o sentido para cor. */
export function variacao({ atual, anterior }: Comparacao, dias: number): { texto: string; sentido: 'alta' | 'queda' | 'neutro' } {
  const base = `vs. ${dias} dias anteriores`;
  if (anterior === 0) return atual > 0 ? { texto: `sem registros nos ${dias} dias anteriores`, sentido: 'neutro' } : { texto: 'sem movimento nos dois períodos', sentido: 'neutro' };
  const delta = Math.round(((atual - anterior) / anterior) * 100);
  if (delta === 0) return { texto: `estável ${base}`, sentido: 'neutro' };
  return delta > 0 ? { texto: `+${numero(delta)}% ${base}`, sentido: 'alta' } : { texto: `−${numero(Math.abs(delta))}% ${base}`, sentido: 'queda' };
}

const DIA_MS = 24 * 60 * 60 * 1000;

export function haQuanto(iso: string | null, agora = Date.now()): string {
  if (!iso) return 'Nunca participou';
  const dias = Math.floor((agora - new Date(iso).getTime()) / DIA_MS);
  if (dias <= 0) return 'Ativo hoje';
  return dias === 1 ? 'Última atividade ontem' : `Última atividade há ${numero(dias)} dias`;
}

/** `2026-12-04` → `04/12`, sem deslocar o dia pelo fuso. */
export function diaCurto(dia: string) {
  const [, mes, d] = dia.split('-');
  return `${d}/${mes}`;
}

export function diaLongo(dia: string) {
  return new Date(`${dia}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'UTC' });
}
