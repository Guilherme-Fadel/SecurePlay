/** Espelha os limites do backend; o servidor continua sendo a autoridade. */
export const DESAFIO_META_MIN = 5;
export const DESAFIO_META_MAX = 500;

export type SituacaoDesafio = 'agendado' | 'em_andamento' | 'concluido' | 'nao_batido' | 'cancelado';

export interface SemanaOpcao { semana_inicio: string; rotulo: string; atual: boolean; ocupada: boolean }

export interface FormDesafio {
  jogo: string;
  semana: string;
  /** Texto do campo numérico (pode estar vazio enquanto o professor digita). */
  meta: string;
}

export interface ValidacaoDesafio {
  erros: Partial<Record<'jogo' | 'semana' | 'meta', string>>;
  payload: { game_key: string; semana_inicio: string; meta: number } | null;
}

export function erroDaMeta(texto: string): string | undefined {
  if (!/^\d{1,3}$/.test(texto.trim())) return `Informe a meta: de ${DESAFIO_META_MIN} a ${DESAFIO_META_MAX} partidas.`;
  const meta = Number(texto);
  if (meta < DESAFIO_META_MIN || meta > DESAFIO_META_MAX) return `A meta precisa ficar entre ${DESAFIO_META_MIN} e ${DESAFIO_META_MAX} partidas.`;
  return undefined;
}

export function validarDesafio(form: FormDesafio, semanas: SemanaOpcao[]): ValidacaoDesafio {
  const erros: ValidacaoDesafio['erros'] = {};
  if (!form.jogo) erros.jogo = 'Escolha um jogo.';
  const semana = semanas.find((item) => item.semana_inicio === form.semana);
  if (!semana) erros.semana = 'Escolha a semana do desafio.';
  else if (semana.ocupada) erros.semana = 'Esta semana já tem um desafio. Escolha outra ou cancele o atual.';
  const erroMeta = erroDaMeta(form.meta);
  if (erroMeta) erros.meta = erroMeta;
  if (Object.keys(erros).length) return { erros, payload: null };
  return { erros, payload: { game_key: form.jogo, semana_inicio: form.semana, meta: Number(form.meta) } };
}

/** Primeira semana livre (a atual, se ainda não tem desafio). */
export function semanaPadrao(semanas: SemanaOpcao[]): string {
  return semanas.find((semana) => !semana.ocupada)?.semana_inicio ?? '';
}

export function rotuloDaSemanaOpcao(semana: SemanaOpcao, indice: number): string {
  const nome = semana.atual ? 'Esta semana' : indice === 1 ? 'Próxima semana' : 'Semana';
  return `${nome} (${semana.rotulo})${semana.ocupada ? ' · já tem desafio' : ''}`;
}

/** "07/12 a 13/12" a partir da segunda-feira (`YYYY-MM-DD`). */
export function rotuloDaSemana(semanaInicio: string): string {
  const [ano, mes, dia] = semanaInicio.split('-').map(Number);
  const domingo = new Date(Date.UTC(ano, mes - 1, dia + 6));
  const curto = (d: number, m: number) => `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
  return `${curto(dia, mes)} a ${curto(domingo.getUTCDate(), domingo.getUTCMonth() + 1)}`;
}

export function rotuloSituacaoDesafio(situacao: SituacaoDesafio): string {
  if (situacao === 'agendado') return 'Agendado';
  if (situacao === 'concluido') return 'Meta batida';
  if (situacao === 'nao_batido') return 'Meta não batida';
  if (situacao === 'cancelado') return 'Cancelado';
  return 'Em andamento';
}

export function resumoDoProgresso(progresso: { total: number; meta: number; alunos_ativos: number | null; alunos_que_jogaram: number | null }): string {
  const partidas = `${progresso.total} de ${progresso.meta} partidas`;
  if (progresso.alunos_ativos === null || progresso.alunos_que_jogaram === null) return partidas;
  return `${partidas} · ${progresso.alunos_que_jogaram} de ${progresso.alunos_ativos} alunos jogaram`;
}
