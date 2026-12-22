/**
 * Textos do card "Desafio da semana" na home do aluno. Linguagem positiva:
 * nunca cobra nem compara colegas; só a turma inteira e o próprio aluno.
 * Dias pelo calendário de Brasília (-03:00, sem horário de verão).
 */
const BRASILIA_OFFSET_MS = 3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

function diaEmBrasilia(ms: number): number {
  return Math.floor((ms - BRASILIA_OFFSET_MS) / DIA_MS);
}

function partidas(n: number): string {
  return n === 1 ? '1 partida' : `${n} partidas`;
}

/** Quanto o próprio aluno ajudou (até o teto por aluno). */
export function textoDaAjuda(minhas: number, teto: number): string {
  if (minhas <= 0) return 'Jogue uma partida e ajude a turma!';
  if (minhas >= teto) return `Você ajudou com ${partidas(minhas)}. Valeu! Agora é a vez dos colegas.`;
  return `Você ajudou com ${partidas(minhas)}!`;
}

/** Quanto falta para a medalha, ou a comemoração. */
export function textoDaMeta(total: number, meta: number, concluido: boolean): string {
  if (concluido || total >= meta) return 'A turma bateu a meta! A medalha da semana é de vocês.';
  const faltam = meta - total;
  return `${faltam === 1 ? 'Falta' : 'Faltam'} ${partidas(faltam)} para a medalha da turma.`;
}

/** Até quando vale: fim exclusivo é a segunda 00:00 de Brasília. */
export function textoDoPrazo(terminaEmIso: string, agora: Date = new Date()): string {
  const fim = new Date(terminaEmIso).getTime();
  if (Number.isNaN(fim)) return '';
  const dias = diaEmBrasilia(fim - 1000) - diaEmBrasilia(agora.getTime());
  if (dias <= 0) return 'Hoje é o último dia!';
  if (dias === 1) return 'Vale até amanhã, domingo.';
  return `Vale até domingo (${dias} dias).`;
}

export function textoDasMedalhas(quantas: number): string | null {
  if (quantas <= 0) return null;
  return quantas === 1 ? 'A turma já tem 1 medalha.' : `A turma já tem ${quantas} medalhas.`;
}
