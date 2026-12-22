import type { MinhaSalaAoVivo } from '@/services/aoVivo';
import type { DesafioDoAluno } from '@/services/desafios';
import type { TarefaDoAluno } from '@/services/tarefas';

/**
 * Avisos da Home do aluno: sala ao vivo, tarefas da turma e desafio da semana.
 * "Novo" = a notificação do aviso (sino) ainda não foi lida: fechar a janela de
 * novidades dá baixa nelas no servidor, então vale em todos os aparelhos da conta.
 */

export type SalaDoAluno = NonNullable<MinhaSalaAoVivo['sala']>;

/** Cinza: nenhuma sala; vermelho: sala aberta e o aluno fora; verde: o aluno está na sala. */
export type EstadoAoVivo = 'sem-sala' | 'aberta' | 'dentro';

export function estadoAoVivo(sala: SalaDoAluno | null | undefined): EstadoAoVivo {
  if (!sala) return 'sem-sala';
  return sala.estou_na_sala ? 'dentro' : 'aberta';
}

/** Avisos com notificação ainda não lida, por tipo (vem do servidor, vale para a conta toda). */
export interface AvisosNaoLidos {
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

/**
 * Só o que é novo: a notificação do aviso ainda não foi lida, a sala segue aberta
 * (e o aluno não entrou), a tarefa segue pendente e o desafio segue em andamento.
 */
export function novidadesDe(dados: DadosDosAvisos, naoLidos: AvisosNaoLidos): Novidades {
  const sala = dados.sala && !dados.sala.estou_na_sala && naoLidos.salas.includes(dados.sala.id) ? dados.sala : null;
  const tarefas = dados.tarefas.filter((tarefa) => naoLidos.tarefas.includes(tarefa.id));
  const desafio = dados.desafio && dados.desafio.status === 'em_andamento' && naoLidos.desafios.includes(dados.desafio.id) ? dados.desafio : null;
  return { sala, tarefas, desafio };
}

export function temNovidade(novidades: Novidades): boolean {
  return !!novidades.sala || novidades.tarefas.length > 0 || !!novidades.desafio;
}

/** Corpo da baixa no servidor: os avisos que a janela mostrou. */
export function avisosParaLer(novidades: Novidades): AvisosNaoLidos {
  return {
    salas: novidades.sala ? [novidades.sala.id] : [],
    tarefas: novidades.tarefas.map((tarefa) => tarefa.id),
    desafios: novidades.desafio ? [novidades.desafio.id] : [],
  };
}

/** Tira dos não lidos o que acabou de ser lido (a janela não reabre antes da próxima leitura). */
export function semOsLidos(naoLidos: AvisosNaoLidos, lidos: AvisosNaoLidos): AvisosNaoLidos {
  return {
    salas: naoLidos.salas.filter((id) => !lidos.salas.includes(id)),
    tarefas: naoLidos.tarefas.filter((id) => !lidos.tarefas.includes(id)),
    desafios: naoLidos.desafios.filter((id) => !lidos.desafios.includes(id)),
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
