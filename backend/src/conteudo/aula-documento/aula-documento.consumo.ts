import type { AulaDocumento, BlocoAula } from './aula-documento.contrato';

/** Leitura: o mesmo ritmo das aulas antigas, 2 s por bloco ou página. */
export const SEGUNDOS_POR_BLOCO = 2;
/** Vídeo pode ser assistido a até 2× a velocidade normal. */
export const VELOCIDADE_MAX_VIDEO = 2;

function segundosBloco(bloco: BlocoAula): number {
  switch (bloco.tipo) {
    case 'quadrinho':
      return SEGUNDOS_POR_BLOCO * Math.max(1, bloco.paginas.length);
    case 'video':
      return bloco.obrigatorio
        ? Math.ceil(bloco.duracao_s / VELOCIDADE_MAX_VIDEO)
        : SEGUNDOS_POR_BLOCO;
    default:
      return SEGUNDOS_POR_BLOCO;
  }
}

/**
 * Tempo mínimo (s) para chegar ao fim de cada etapa, acumulado desde a abertura.
 * A primeira etapa conta ao abrir a aula, como a primeira página das aulas antigas.
 * Ex.: [0, 12, 20] = a segunda etapa (índice 1) só pode ser registrada 12 s depois de abrir a aula.
 */
export function segundosMinimosAteEtapa(doc: AulaDocumento): number[] {
  const acumulado: number[] = [];
  let total = 0;
  for (const etapa of doc.etapas) {
    acumulado.push(total);
    total += etapa.blocos.reduce((soma, b) => soma + segundosBloco(b), 0);
  }
  return acumulado;
}

/**
 * Maior etapa (índice) que o tempo decorrido permite registrar.
 * Sem etapas, devolve 0.
 */
export function etapaMaximaPermitida(
  doc: AulaDocumento,
  decorridoMs: number,
): number {
  const limites = segundosMinimosAteEtapa(doc);
  const segundos = Math.max(0, decorridoMs) / 1000;
  let maxima = 0;
  limites.forEach((limite, i) => {
    if (segundos + 1e-9 >= limite) maxima = i;
  });
  return maxima;
}
