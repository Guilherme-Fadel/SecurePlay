import type { Socket } from 'socket.io-client';
import { invalidateAdminResources } from '@/lib/adminCache';
import { api } from './api';
import type { Paginado } from './turmas';

/** Modo ao vivo em sala (J5): rotas da turma (gestão) e eventos do Socket.IO. */

export type FaseSala = 'lobby' | 'pergunta' | 'resultado' | 'placar' | 'encerrada';

export interface PerguntaVisivel {
  indice: number;
  texto: string;
  alternativas: string[];
}

export interface ResultadoPergunta {
  correta: number;
  distribuicao: number[];
  respostas: number;
  acertos: number;
}

/** Tela do professor (projetada): a resposta certa só aparece depois de a pergunta fechar. */
export interface VisaoProfessor {
  sala: {
    id: string;
    codigo: string;
    turma_id: number;
    fonte_titulo: string;
    tempo_segundos: number;
    fase: FaseSala;
    indice: number;
    total: number;
    pausada: boolean;
    fecha_em: number | null;
    restante_ms: number | null;
    agora: number;
    ultima: boolean;
  };
  participantes: Array<{ id: number; apelido: string }>;
  pergunta: PerguntaVisivel | null;
  respondidas: number;
  resultado: ResultadoPergunta | null;
  placar: Array<{ posicao: number; apelido: string; pontos: number; acertos: number }>;
}

/** Tela do aluno: só os próprios pontos e a própria posição. */
export interface VisaoAluno {
  sala_id: string;
  fonte_titulo: string;
  tempo_segundos: number;
  fase: FaseSala;
  indice: number;
  total: number;
  pausada: boolean;
  fecha_em: number | null;
  restante_ms: number | null;
  agora: number;
  apelido: string;
  pergunta: PerguntaVisivel | null;
  minha_resposta: number | null;
  resultado: { correta: number; alternativa: number | null; acertei: boolean; pontos: number } | null;
  eu: { pontos: number; acertos: number; posicao: number | null; participantes: number };
}

export interface OpcoesAoVivo {
  aulas: Array<{ aula_id: number; titulo: string; modulo_titulo: string; perguntas: number }>;
  temas: Array<{ id: number; titulo: string; perguntas: number }>;
  tempos: number[];
  tempo_padrao: number;
  max_perguntas: number;
  max_participantes: number;
}

export interface SalaAberta {
  id: string;
  codigo: string;
  fase: FaseSala;
  fonte_titulo: string;
  participantes: number;
}

export interface NovaSalaAoVivo {
  fonte: 'aula' | 'banco';
  fonte_id: number;
  tempo: number;
  quantidade?: number;
}

export interface SalaEncerradaResumo {
  id: number;
  fonte: 'aula' | 'banco';
  fonte_titulo: string;
  tempo_pergunta: number;
  total_perguntas: number;
  participantes: number;
  acerto_medio: number;
  iniciada_em: string;
  encerrada_em: string;
}

/** Só para a gestão: nome real e o apelido que os colegas viram (regra S10). */
export interface SalaEncerradaDetalhe extends SalaEncerradaResumo {
  perguntas: Array<ResultadoPergunta & { texto: string; alternativas: string[]; percentual: number }>;
  alunos: Array<{ id: number; name: string; apelido: string; posicao: number; pontos: number; acertos: number; respondidas: number }>;
}

const base = (turmaId: number) => `/turmas/${turmaId}/ao-vivo`;

export async function opcoesAoVivo(turmaId: number): Promise<OpcoesAoVivo> {
  return (await api.get(`${base(turmaId)}/opcoes`)).data;
}

export async function salaAbertaDaTurma(turmaId: number): Promise<SalaAberta | null> {
  return ((await api.get(`${base(turmaId)}/aberta`)).data as { sala: SalaAberta | null }).sala;
}

export async function criarSalaAoVivo(turmaId: number, sala: NovaSalaAoVivo): Promise<{ id: string; codigo: string }> {
  return (await api.post(base(turmaId), sala)).data;
}

export async function encerrarSalaAoVivo(turmaId: number, salaId: string, empresaId?: number): Promise<{ registro_id: number | null }> {
  const result = await api.post(`${base(turmaId)}/${salaId}/encerrar`);
  invalidateAdminResources(empresaId, 'classes');
  return result.data;
}

export async function listarSalasAoVivo(turmaId: number, filtros: { page?: number; pageSize?: number }): Promise<Paginado<SalaEncerradaResumo>> {
  return (await api.get(`${base(turmaId)}/salas`, { params: filtros })).data;
}

export async function detalheSalaAoVivo(turmaId: number, id: number): Promise<SalaEncerradaDetalhe> {
  return (await api.get(`${base(turmaId)}/salas/${id}`)).data;
}

export type RespostaSocket<T> = { ok: true; visao: T } | { ok: false; erro: string };

const SEM_CONEXAO = 'A conexão caiu. Tentando de novo…';

/** Emite um evento e espera a confirmação do servidor (com tempo limite). */
export function emitirAoVivo<T>(socket: Socket, evento: string, payload: Record<string, unknown>): Promise<RespostaSocket<T>> {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(evento, payload, (erro: Error | null, resposta?: RespostaSocket<T>) => {
      resolve(erro || !resposta ? { ok: false, erro: SEM_CONEXAO } : resposta);
    });
  });
}

/** Tempo restante pelo relógio do servidor (a visão traz `agora` do servidor). */
export function restanteMs(fechaEm: number | null, agoraServidor: number, recebidoEm: number, agoraLocal = Date.now()): number {
  if (fechaEm === null) return 0;
  return Math.max(0, fechaEm - (agoraServidor + (agoraLocal - recebidoEm)));
}

/** Sala aberta da turma do próprio aluno (aviso da Home). O código só vem para quem é da turma. */
export interface MinhaSalaAoVivo {
  sala: {
    id: string;
    codigo: string;
    fonte_titulo: string;
    fase: FaseSala;
    estou_na_sala: boolean;
  } | null;
}

export async function minhaSalaAoVivo(): Promise<MinhaSalaAoVivo> {
  return (await api.get('/minha-sala-ao-vivo')).data;
}
