import type { MinhaSalaAoVivo } from '@/services/aoVivo';
import type { DesafioDoAluno } from '@/services/desafios';
import type { TarefaDoAluno } from '@/services/tarefas';

/**
 * Avisos da Home do aluno: sala ao vivo, tarefas da turma e desafio da semana.
 * O que já apareceu no aviso de novidades fica guardado neste aparelho
 * (localStorage, por usuário), sem mudar o banco.
 */

export type SalaDoAluno = NonNullable<MinhaSalaAoVivo['sala']>;

/** Cinza: nenhuma sala; vermelho: sala aberta e o aluno fora; verde: o aluno está na sala. */
export type EstadoAoVivo = 'sem-sala' | 'aberta' | 'dentro';

export function estadoAoVivo(sala: SalaDoAluno | null | undefined): EstadoAoVivo {
  if (!sala) return 'sem-sala';
  return sala.estou_na_sala ? 'dentro' : 'aberta';
}

export interface Vistos {
  salas: string[];
  tarefas: number[];
  desafios: number[];
}

export interface Novidades {
  sala: SalaDoAluno | null;
  tarefas: TarefaDoAluno[];
  desafio: DesafioDoAluno | null;
}

export interface DadosDosAvisos {
  sala: SalaDoAluno | null;
  tarefas: TarefaDoAluno[];
  desafio: DesafioDoAluno | null;
}

const LIMITE_POR_TIPO = 60;
const VAZIO: Vistos = { salas: [], tarefas: [], desafios: [] };

export function chaveDosVistos(usuarioId: number): string {
  return `secureplay:home-avisos:v1:${usuarioId}`;
}

function lista<T>(valor: unknown, tipo: 'string' | 'number'): T[] {
  return Array.isArray(valor) ? (valor.filter((item) => typeof item === tipo) as T[]).slice(-LIMITE_POR_TIPO) : [];
}

/** Lê o que já foi visto; qualquer conteúdo estranho vira "nada visto". */
export function lerVistos(bruto: string | null): Vistos {
  if (!bruto) return VAZIO;
  try {
    const dado = JSON.parse(bruto) as Record<string, unknown> | null;
    if (!dado || typeof dado !== 'object') return VAZIO;
    return { salas: lista<string>(dado.salas, 'string'), tarefas: lista<number>(dado.tarefas, 'number'), desafios: lista<number>(dado.desafios, 'number') };
  } catch {
    return VAZIO;
  }
}

/** Só o que é novo: sala em que ainda não entrou, tarefa pendente e desafio em andamento nunca mostrados. */
export function novidadesDe(dados: DadosDosAvisos, vistos: Vistos): Novidades {
  const sala = dados.sala && !dados.sala.estou_na_sala && !vistos.salas.includes(dados.sala.id) ? dados.sala : null;
  const tarefas = dados.tarefas.filter((tarefa) => !vistos.tarefas.includes(tarefa.id));
  const desafio = dados.desafio && dados.desafio.status === 'em_andamento' && !vistos.desafios.includes(dados.desafio.id) ? dados.desafio : null;
  return { sala, tarefas, desafio };
}

export function temNovidade(novidades: Novidades): boolean {
  return !!novidades.sala || novidades.tarefas.length > 0 || !!novidades.desafio;
}

function somar<T>(atuais: T[], novos: T[]): T[] {
  return [...atuais.filter((item) => !novos.includes(item)), ...novos].slice(-LIMITE_POR_TIPO);
}

export function marcarVistos(vistos: Vistos, novidades: Novidades): Vistos {
  return {
    salas: somar(vistos.salas, novidades.sala ? [novidades.sala.id] : []),
    tarefas: somar(vistos.tarefas, novidades.tarefas.map((tarefa) => tarefa.id)),
    desafios: somar(vistos.desafios, novidades.desafio ? [novidades.desafio.id] : []),
  };
}

/** Ordem dos avisos no carrossel de novidades: sala aberta, tarefas novas, desafio novo. */
export type AvisoNovo = { tipo: 'sala'; sala: SalaDoAluno } | { tipo: 'tarefas'; tarefas: TarefaDoAluno[] } | { tipo: 'desafio'; desafio: DesafioDoAluno };

export function avisosEmOrdem(novidades: Novidades): AvisoNovo[] {
  const avisos: AvisoNovo[] = [];
  if (novidades.sala) avisos.push({ tipo: 'sala', sala: novidades.sala });
  if (novidades.tarefas.length) avisos.push({ tipo: 'tarefas', tarefas: novidades.tarefas });
  if (novidades.desafio) avisos.push({ tipo: 'desafio', desafio: novidades.desafio });
  return avisos;
}

/** Próximo slide do carrossel, dando a volta no fim e no começo. */
export function proximoIndice(atual: number, passo: number, total: number): number {
  if (total <= 0) return 0;
  return (((atual + passo) % total) + total) % total;
}
