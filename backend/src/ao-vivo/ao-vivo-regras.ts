import { randomInt } from 'crypto';

/** Regras do modo ao vivo em sala (J5), sem dependências: pontuação, código e placar. */

export const MAX_PARTICIPANTES = 60;
export const MAX_PERGUNTAS = 15;
export const TEMPOS_PERMITIDOS = [10, 20, 30] as const;
export type TempoPergunta = (typeof TEMPOS_PERMITIDOS)[number];
export const TEMPO_PADRAO: TempoPergunta = 20;
/** A sala, o código e as respostas vivem no Redis por até 2 h. */
export const TTL_SALA_SEGUNDOS = 2 * 60 * 60;
/** Depois de encerrada, a sala fica legível por alguns minutos para quem reconectar. */
export const TTL_ENCERRADA_SEGUNDOS = 10 * 60;
export const PONTOS_MAXIMOS = 1000;
export const PONTOS_MINIMOS_ACERTO = 500;
export const TOP_PLACAR = 5;
/** Tentativas de código por aluno por minuto (contra adivinhação). */
export const TENTATIVAS_POR_MINUTO = 10;

export const CODIGO_REGEX = /^\d{6}$/;

/** Código de 6 dígitos com gerador criptográfico; a unicidade é garantida no Redis (SET NX). */
export function gerarCodigo(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function tempoValido(valor: unknown): valor is TempoPergunta {
  return TEMPOS_PERMITIDOS.includes(valor as TempoPergunta);
}

/**
 * Pontos de uma resposta, com o relógio do servidor: acerto vale 1000 × fator de tempo,
 * caindo linearmente até 500 no fim do tempo; erro ou resposta fora do tempo vale 0.
 */
export function pontuar(
  acertou: boolean,
  decorridoMs: number,
  limiteMs: number,
): number {
  if (!acertou || !(limiteMs > 0) || decorridoMs > limiteMs) return 0;
  const fracao = Math.min(1, Math.max(0, decorridoMs / limiteMs));
  return Math.max(
    PONTOS_MINIMOS_ACERTO,
    Math.round(PONTOS_MAXIMOS * (1 - fracao / 2)),
  );
}

export interface LinhaPlacar {
  usuarioId: number;
  apelido: string;
  pontos: number;
  acertos: number;
  /** Ordem de entrada na sala: desempate estável. */
  entrada: number;
}

export interface PosicaoNoPlacar extends LinhaPlacar {
  posicao: number;
}

/**
 * Placar em ordem: mais pontos, depois mais acertos, depois quem entrou antes.
 * Empate em pontos e acertos divide a posição (1, 1, 3...).
 */
export function ordenarPlacar(linhas: LinhaPlacar[]): PosicaoNoPlacar[] {
  const ordenadas = [...linhas].sort(
    (a, b) =>
      b.pontos - a.pontos || b.acertos - a.acertos || a.entrada - b.entrada,
  );
  let anterior: LinhaPlacar | null = null;
  let posicao = 0;
  return ordenadas.map((linha, indice) => {
    if (
      !anterior ||
      anterior.pontos !== linha.pontos ||
      anterior.acertos !== linha.acertos
    )
      posicao = indice + 1;
    anterior = linha;
    return { ...linha, posicao };
  });
}

/** Percentual inteiro de acerto (0 sem respostas). */
export function percentualDeAcerto(acertos: number, total: number): number {
  return total > 0 ? Math.round((acertos / total) * 100) : 0;
}
