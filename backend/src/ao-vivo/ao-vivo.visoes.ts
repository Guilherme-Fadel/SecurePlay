import {
  TOP_PLACAR,
  ordenarPlacar,
  type PosicaoNoPlacar,
} from './ao-vivo-regras';
import type { ParticipanteSala, RespostaSala } from './ao-vivo.store';
import type { FaseSala, PerguntaFechada, SalaEstado } from './ao-vivo.tipos';

/** Tela do professor (projetada): nunca leva a resposta certa da pergunta aberta. */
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
  pergunta: { indice: number; texto: string; alternativas: string[] } | null;
  respondidas: number;
  resultado: PerguntaFechada | null;
  placar: Array<{
    posicao: number;
    apelido: string;
    pontos: number;
    acertos: number;
  }>;
}

/** Tela do aluno: só os próprios pontos e posição; a certa só depois de a pergunta fechar. */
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
  pergunta: { indice: number; texto: string; alternativas: string[] } | null;
  minha_resposta: number | null;
  resultado: {
    correta: number;
    alternativa: number | null;
    acertei: boolean;
    pontos: number;
  } | null;
  eu: {
    pontos: number;
    acertos: number;
    posicao: number | null;
    participantes: number;
  };
}

export function placarDaSala(
  sala: SalaEstado,
  participantes: ParticipanteSala[],
): PosicaoNoPlacar[] {
  return ordenarPlacar(
    participantes
      .filter((p) => !p.removido)
      .map((p) => {
        const pontuacao = sala.placar[String(p.usuarioId)];
        return {
          usuarioId: p.usuarioId,
          apelido: p.apelido,
          pontos: pontuacao?.pontos ?? 0,
          acertos: pontuacao?.acertos ?? 0,
          entrada: p.entrada,
        };
      }),
  );
}

function perguntaVisivel(sala: SalaEstado) {
  if (sala.indice < 0 || sala.fase === 'lobby') return null;
  const pergunta = sala.perguntas[sala.indice];
  if (!pergunta) return null;
  // Só texto e alternativas: `correta` nunca sai daqui.
  return {
    indice: sala.indice,
    texto: pergunta.texto,
    alternativas: [...pergunta.alternativas],
  };
}

function resultadoVisivel(sala: SalaEstado): PerguntaFechada | null {
  if (sala.fase === 'pergunta' || sala.fase === 'lobby') return null;
  return sala.fechadas[sala.indice] ?? null;
}

export function visaoProfessor(
  sala: SalaEstado,
  participantes: ParticipanteSala[],
  respondidas: number,
  agora: number,
): VisaoProfessor {
  const placar = placarDaSala(sala, participantes);
  return {
    sala: {
      id: sala.id,
      codigo: sala.codigo,
      turma_id: sala.turmaId,
      fonte_titulo: sala.fonte.titulo,
      tempo_segundos: sala.tempoSegundos,
      fase: sala.fase,
      indice: sala.indice,
      total: sala.perguntas.length,
      pausada: sala.pausada,
      fecha_em: sala.fechaEm,
      restante_ms: sala.restanteMs,
      agora,
      ultima: sala.indice >= sala.perguntas.length - 1,
    },
    participantes: participantes
      .filter((p) => !p.removido)
      .map((p) => ({ id: p.usuarioId, apelido: p.apelido })),
    pergunta: perguntaVisivel(sala),
    respondidas: sala.fase === 'pergunta' ? respondidas : 0,
    resultado: resultadoVisivel(sala),
    placar: placar.slice(0, TOP_PLACAR).map((linha) => ({
      posicao: linha.posicao,
      apelido: linha.apelido,
      pontos: linha.pontos,
      acertos: linha.acertos,
    })),
  };
}

function resultadoDoAluno(
  sala: SalaEstado,
  usuarioId: number,
): VisaoAluno['resultado'] {
  const fechada = resultadoVisivel(sala);
  if (!fechada) return null;
  const ultima = sala.placar[String(usuarioId)]?.ultima ?? {
    alternativa: null,
    pontos: 0,
  };
  return {
    correta: fechada.correta,
    alternativa: ultima.alternativa,
    acertei: ultima.alternativa === fechada.correta,
    pontos: ultima.pontos,
  };
}

export function visaoAluno(
  sala: SalaEstado,
  participante: ParticipanteSala,
  contexto: {
    placar: PosicaoNoPlacar[];
    resposta: RespostaSala | undefined;
    agora: number;
  },
): VisaoAluno {
  const minha = contexto.placar.find(
    (linha) => linha.usuarioId === participante.usuarioId,
  );
  const aberta = sala.fase === 'pergunta';
  return {
    sala_id: sala.id,
    fonte_titulo: sala.fonte.titulo,
    tempo_segundos: sala.tempoSegundos,
    fase: sala.fase,
    indice: sala.indice,
    total: sala.perguntas.length,
    pausada: sala.pausada,
    fecha_em: sala.fechaEm,
    restante_ms: sala.restanteMs,
    agora: contexto.agora,
    apelido: participante.apelido,
    pergunta: perguntaVisivel(sala),
    minha_resposta: aberta ? (contexto.resposta?.alternativa ?? null) : null,
    resultado: resultadoDoAluno(sala, participante.usuarioId),
    eu: {
      pontos: minha?.pontos ?? 0,
      acertos: minha?.acertos ?? 0,
      posicao: minha?.posicao ?? null,
      participantes: contexto.placar.length,
    },
  };
}
