/**
 * Textos do bloco "Tarefas da turma" na home do aluno. Dias contados pelo
 * calendário de Brasília (-03:00, sem horário de verão), como o resto da turma.
 * Atraso só avisa: o texto convida a fazer, nunca pune.
 */
const BRASILIA_OFFSET_MS = 3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

function diaEmBrasilia(ms: number): number {
  return Math.floor((ms - BRASILIA_OFFSET_MS) / DIA_MS);
}

function hora(ms: number): string {
  const local = new Date(ms - BRASILIA_OFFSET_MS);
  const minutos = local.getUTCMinutes();
  return `${local.getUTCHours()}h${minutos ? String(minutos).padStart(2, '0') : ''}`;
}

export interface PrazoDoAluno {
  texto: string;
  /** Prazo hoje ou amanhã: destaque leve. */
  perto: boolean;
  /** Prazo passou e ainda não fez: selo de aviso. */
  atrasada: boolean;
}

export function prazoDoAluno(prazoIso: string, agora: Date = new Date()): PrazoDoAluno {
  const prazo = new Date(prazoIso).getTime();
  if (Number.isNaN(prazo)) return { texto: '', perto: false, atrasada: false };
  if (prazo < agora.getTime()) return { texto: 'O prazo passou, mas ainda dá tempo de fazer!', perto: false, atrasada: true };
  const dias = diaEmBrasilia(prazo) - diaEmBrasilia(agora.getTime());
  if (dias <= 0) return { texto: `Vence hoje, às ${hora(prazo)}`, perto: true, atrasada: false };
  if (dias === 1) return { texto: `Vence amanhã, às ${hora(prazo)}`, perto: true, atrasada: false };
  return { texto: `Vence em ${dias} dias`, perto: false, atrasada: false };
}

export function rotuloDoTipo(tipo: 'aula' | 'jogo'): string {
  return tipo === 'aula' ? 'Aula' : 'Jogo';
}

export function resumoFeitas(quantas: number): string | null {
  if (quantas <= 0) return null;
  return quantas === 1 ? 'Você terminou 1 tarefa nos últimos dias. Mandou bem!' : `Você terminou ${quantas} tarefas nos últimos dias. Mandou bem!`;
}
