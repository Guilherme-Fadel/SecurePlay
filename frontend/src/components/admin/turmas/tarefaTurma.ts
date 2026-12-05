import { brasiliaLocalToIso, formatarAbertura, isoToBrasiliaLocal } from '@/lib/brasiliaTime';

/** Espelha os limites do backend (texto aparado); o servidor continua sendo a autoridade. */
export const TAREFA_TITULO_MAX = 120;
export const TAREFA_INSTRUCAO_MAX = 280;
export const TAREFA_PRAZO_MAX_DIAS = 400;

const DIA_MS = 24 * 60 * 60 * 1000;
const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export type TipoTarefa = 'aula' | 'jogo';
export type StatusNaTurma = 'no_prazo' | 'atrasada' | 'pendente';
export type SituacaoDaTarefa = 'agendada' | 'em_andamento' | 'encerrada' | 'cancelada';

export interface AulaOpcao { aula_id: number; titulo: string; estado: 'fechada' | 'agendada' | 'aberta'; abre_em: string | null }

export interface FormTarefa {
  tipo: TipoTarefa;
  /** `aula_id` (como texto) ou slug do jogo; vazio = nada escolhido. */
  alvo: string;
  titulo: string;
  instrucao: string;
  inicio: 'agora' | 'agendar';
  comecaLocal: string;
  prazoLocal: string;
}

export interface ValidacaoTarefa {
  valido: boolean;
  erros: Partial<Record<'alvo' | 'titulo' | 'instrucao' | 'comeca' | 'prazo', string>>;
  payload: {
    tipo: TipoTarefa;
    aula_id?: number;
    game_key?: string;
    titulo?: string;
    instrucao?: string;
    comeca_em?: string;
    prazo: string;
  } | null;
}

/** Valor inicial do prazo: daqui a 7 dias, às 18h de Brasília. */
export function prazoPadrao(agora = new Date()): string {
  return `${isoToBrasiliaLocal(new Date(agora.getTime() + 7 * DIA_MS).toISOString()).slice(0, 10)}T18:00`;
}

function erroDaAula(aula: AulaOpcao | undefined, comecaIso: string): string | undefined {
  if (!aula) return 'Escolha uma aula da jornada.';
  if (aula.estado === 'fechada' || !aula.abre_em) return 'Esta aula ainda está fechada. Abra ou agende a aula na aba Jornada antes.';
  if (new Date(aula.abre_em).getTime() > new Date(comecaIso).getTime()) return `Esta aula só abre em ${formatarAbertura(aula.abre_em)}. Comece a tarefa depois disso.`;
  return undefined;
}

function erroDoPrazo(prazoLocal: string, comecaIso: string, agora: Date): string | undefined {
  if (!LOCAL.test(prazoLocal)) return 'Escolha a data e a hora do prazo.';
  const prazo = new Date(brasiliaLocalToIso(prazoLocal)).getTime();
  if (prazo <= new Date(comecaIso).getTime()) return 'O prazo precisa ser depois do início.';
  if (prazo <= agora.getTime()) return 'O prazo precisa estar no futuro.';
  if (prazo > agora.getTime() + TAREFA_PRAZO_MAX_DIAS * DIA_MS) return `O prazo pode ser de no máximo ${TAREFA_PRAZO_MAX_DIAS} dias.`;
  return undefined;
}

/** Validação da nova tarefa no horário de Brasília (mesmas regras do servidor). */
export function validarTarefa(form: FormTarefa, aulas: AulaOpcao[], agora = new Date()): ValidacaoTarefa {
  const erros: ValidacaoTarefa['erros'] = {};
  const titulo = form.titulo.trim();
  const instrucao = form.instrucao.trim();
  if (titulo.length > TAREFA_TITULO_MAX) erros.titulo = `O título aceita no máximo ${TAREFA_TITULO_MAX} caracteres.`;
  if (instrucao.length > TAREFA_INSTRUCAO_MAX) erros.instrucao = `A instrução aceita no máximo ${TAREFA_INSTRUCAO_MAX} caracteres.`;
  let comecaIso = agora.toISOString();
  if (form.inicio === 'agendar') {
    if (!LOCAL.test(form.comecaLocal)) erros.comeca = 'Escolha a data e a hora de início.';
    else if (new Date(brasiliaLocalToIso(form.comecaLocal)).getTime() <= agora.getTime()) erros.comeca = 'Escolha um início a partir de agora.';
    else comecaIso = brasiliaLocalToIso(form.comecaLocal);
  }
  if (!form.alvo) erros.alvo = form.tipo === 'aula' ? 'Escolha uma aula da jornada.' : 'Escolha um jogo.';
  else if (form.tipo === 'aula') {
    const erro = erroDaAula(aulas.find((aula) => String(aula.aula_id) === form.alvo), comecaIso);
    if (erro) erros.alvo = erro;
  }
  const erroPrazo = erroDoPrazo(form.prazoLocal, comecaIso, agora);
  if (erroPrazo) erros.prazo = erroPrazo;
  if (Object.keys(erros).length) return { valido: false, erros, payload: null };
  return {
    valido: true,
    erros,
    payload: {
      tipo: form.tipo,
      ...(form.tipo === 'aula' ? { aula_id: Number(form.alvo) } : { game_key: form.alvo }),
      ...(titulo ? { titulo } : {}),
      ...(instrucao ? { instrucao } : {}),
      ...(form.inicio === 'agendar' ? { comeca_em: comecaIso } : {}),
      prazo: brasiliaLocalToIso(form.prazoLocal),
    },
  };
}

export function rotuloStatusNaTurma(status: StatusNaTurma): string {
  if (status === 'no_prazo') return 'No prazo';
  if (status === 'atrasada') return 'Com atraso';
  return 'Não fez';
}

export function rotuloSituacao(situacao: SituacaoDaTarefa): string {
  if (situacao === 'agendada') return 'Agendada';
  if (situacao === 'encerrada') return 'Prazo encerrado';
  if (situacao === 'cancelada') return 'Cancelada';
  return 'Em andamento';
}

export function feitas(contagem: { no_prazo: number; atrasadas: number }): number {
  return contagem.no_prazo + contagem.atrasadas;
}

export function percentualFeitas(contagem: { no_prazo: number; atrasadas: number; total_alunos: number }): number {
  return contagem.total_alunos ? Math.round((feitas(contagem) / contagem.total_alunos) * 100) : 0;
}
