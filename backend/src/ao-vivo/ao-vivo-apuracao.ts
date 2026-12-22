import { pontuar } from './ao-vivo-regras';
import type { ParticipanteSala, RespostaSala } from './ao-vivo.store';
import type { PontuacaoAluno, SalaEstado } from './ao-vivo.tipos';

/** Transições puras do estado da sala (o relógio é sempre o do servidor). */

export function abrirPergunta(sala: SalaEstado, indice: number, agora: number) {
  sala.fase = 'pergunta';
  sala.indice = indice;
  sala.abertaEm = agora;
  sala.fechaEm = agora + sala.tempoSegundos * 1000;
  sala.restanteMs = null;
}

export function perguntaVencida(sala: SalaEstado, agora: number): boolean {
  return (
    sala.fase === 'pergunta' &&
    !sala.pausada &&
    sala.fechaEm !== null &&
    agora > sala.fechaEm
  );
}

/** Professor saiu: congela o tempo restante da pergunta aberta. */
export function pausarSala(sala: SalaEstado, agora: number) {
  sala.pausada = true;
  if (sala.fase === 'pergunta') {
    sala.restanteMs = Math.max(0, (sala.fechaEm ?? agora) - agora);
    sala.fechaEm = null;
  }
}

/** Professor voltou: o tempo da pausa não conta para a pontuação. */
export function retomarSala(sala: SalaEstado, agora: number) {
  sala.pausada = false;
  if (sala.fase === 'pergunta') {
    sala.fechaEm = agora + (sala.restanteMs ?? 0);
    sala.abertaEm = sala.fechaEm - sala.tempoSegundos * 1000;
  }
  sala.restanteMs = null;
}

function somar(
  atual: PontuacaoAluno | undefined,
  resposta: { alternativa: number; pontos: number } | undefined,
  acertou: boolean,
): PontuacaoAluno {
  const base = atual ?? { pontos: 0, acertos: 0, respondidas: 0, ultima: null };
  return {
    pontos: base.pontos + (resposta?.pontos ?? 0),
    acertos: base.acertos + (acertou ? 1 : 0),
    respondidas: base.respondidas + (resposta ? 1 : 0),
    ultima: {
      alternativa: resposta?.alternativa ?? null,
      pontos: resposta?.pontos ?? 0,
    },
  };
}

/**
 * Fecha a pergunta atual: distribuição, acertos e pontos de cada participante ativo.
 * Respostas de quem foi removido não contam.
 */
export function apurarPergunta(
  sala: SalaEstado,
  respostas: RespostaSala[],
  participantes: ParticipanteSala[],
) {
  const pergunta = sala.perguntas[sala.indice];
  const limiteMs = sala.tempoSegundos * 1000;
  const ativos = participantes
    .filter((p) => !p.removido)
    .map((p) => p.usuarioId);
  const presentes = new Set(ativos);
  const distribuicao = pergunta.alternativas.map(() => 0);
  const porAluno = new Map<number, { alternativa: number; pontos: number }>();
  for (const resposta of respostas) {
    if (!presentes.has(resposta.usuarioId)) continue;
    if (resposta.alternativa >= 0 && resposta.alternativa < distribuicao.length)
      distribuicao[resposta.alternativa]++;
    const acertou = resposta.alternativa === pergunta.correta;
    porAluno.set(resposta.usuarioId, {
      alternativa: resposta.alternativa,
      pontos: pontuar(acertou, resposta.decorridoMs, limiteMs),
    });
  }
  for (const usuarioId of ativos) {
    const resposta = porAluno.get(usuarioId);
    sala.placar[String(usuarioId)] = somar(
      sala.placar[String(usuarioId)],
      resposta,
      resposta?.alternativa === pergunta.correta,
    );
  }
  sala.fechadas[sala.indice] = {
    correta: pergunta.correta,
    distribuicao,
    respostas: porAluno.size,
    acertos: [...porAluno.values()].filter(
      (r) => r.alternativa === pergunta.correta,
    ).length,
  };
  sala.fase = 'resultado';
  sala.fechaEm = null;
  sala.restanteMs = null;
}
