import type { AcessoUsuario } from '@/services/usuarioAtividade';

const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;

/** "agora", "há 12 min", "há 3 h", "ontem", "há 9 dias", "12/03/2026". */
export function quandoRelativo(iso: string | null, agora = Date.now()): string {
  if (!iso) return 'Sem registro';
  const diff = Math.max(0, agora - new Date(iso).getTime());
  if (diff < 5 * MIN) return 'Agora';
  if (diff < HORA) return `Há ${Math.floor(diff / MIN)} min`;
  if (diff < DIA) return `Há ${Math.floor(diff / HORA)} h`;
  const dias = Math.floor(diff / DIA);
  if (dias === 1) return 'Ontem';
  if (dias < 60) return `Há ${dias} dias`;
  return new Date(iso).toLocaleDateString('pt-BR');
}

export function dataHora(iso: string | null): string {
  if (!iso) return 'Sem registro';
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
}

/** O mais recente entre o uso da conta e o login. */
export function ultimoAcesso(acesso: AcessoUsuario | undefined): string | null {
  const datas = [acesso?.ultimoUso, acesso?.ultimoLogin].filter((d): d is string => Boolean(d));
  return datas.sort().pop() ?? null;
}

export const TIPO_ATIVIDADE: Record<string, string> = {
  lesson: 'Aula concluída',
  lesson_quiz: 'Quiz da aula',
  module: 'Módulo concluído',
  challenge: 'Missão diária',
  arcade: 'Partida de jogo',
};
