/**
 * Dificuldade adaptativa do arcade (J8): regras puras, sem banco.
 *
 * - Faixa etária vem da TURMA (`turma.faixa_etaria`); aluno sem turma usa 9 a 10 anos.
 *   Não pedimos idade nem data de nascimento da criança (minimização LGPD).
 * - Nível por aluno e por jogo: 1 fácil, 2 médio, 3 difícil. Faixa 6 a 8 vai até o 2.
 * - A cada partida concluída: média de acerto das últimas 5 partidas do jogo; ≥ 80% sobe
 *   um nível, ≤ 40% desce um, senão mantém. Muda no máximo 1 nível por partida e só
 *   depois de pelo menos 3 partidas seguidas no nível atual.
 * - Turma com nível travado (para todos os jogos ou por jogo): todos jogam nele e a
 *   adaptação não muda o nível do aluno, mas a partida continua no histórico.
 */
export type FaixaEtaria = '6-8' | '9-10';
export type NivelJogo = 1 | 2 | 3;

export const FAIXAS_ETARIAS: readonly FaixaEtaria[] = ['6-8', '9-10'];
export const FAIXA_PADRAO: FaixaEtaria = '9-10';
export const NIVEIS_JOGO: readonly NivelJogo[] = [1, 2, 3];
export const NOME_DO_NIVEL: Record<NivelJogo, string> = {
  1: 'Fácil',
  2: 'Médio',
  3: 'Difícil',
};

/** Jogos do arcade com nível (slugs do catálogo). */
export const JOGOS_COM_NIVEL = [
  'quiz-relampago',
  'caca-phishing',
  'classificacao-dados',
  'termotech',
] as const;
export type JogoComNivel = (typeof JOGOS_COM_NIVEL)[number];

export const JANELA_DE_PARTIDAS = 5;
export const MIN_PARTIDAS_NO_NIVEL = 3;
export const ACERTO_PARA_SUBIR = 80;
export const ACERTO_PARA_DESCER = 40;

/** Dificuldade gravada na partida (`arcade_run.dificuldade`) no momento do start. */
export interface DificuldadePartida {
  nivel: NivelJogo;
  faixa: FaixaEtaria;
  /** Nível veio da trava da turma: a partida entra no histórico sem mudar o nível. */
  travado: boolean;
}

/** Parâmetros de hoje (antes do J8): 9 a 10 anos no nível médio. */
export const DIFICULDADE_PADRAO: DificuldadePartida = {
  nivel: 2,
  faixa: FAIXA_PADRAO,
  travado: false,
};

export function ehFaixaEtaria(valor: unknown): valor is FaixaEtaria {
  return valor === '6-8' || valor === '9-10';
}

export function ehNivelJogo(valor: unknown): valor is NivelJogo {
  return valor === 1 || valor === 2 || valor === 3;
}

export function ehJogoComNivel(valor: unknown): valor is JogoComNivel {
  return JOGOS_COM_NIVEL.some((slug) => slug === valor);
}

export function faixaOuPadrao(valor: unknown): FaixaEtaria {
  return ehFaixaEtaria(valor) ? valor : FAIXA_PADRAO;
}

/** Faixa 6 a 8 anos vai até o nível médio. */
export function tetoDaFaixa(faixa: FaixaEtaria): NivelJogo {
  return faixa === '6-8' ? 2 : 3;
}

/** Primeiro nível de quem nunca jogou: 6 a 8 começa no fácil; 9 a 10 no médio (o jogo de hoje). */
export function nivelInicial(faixa: FaixaEtaria): NivelJogo {
  return faixa === '6-8' ? 1 : 2;
}

export function limitarNivel(nivel: number, faixa: FaixaEtaria): NivelJogo {
  const teto = tetoDaFaixa(faixa);
  const inteiro = Number.isInteger(nivel) ? nivel : 1;
  return Math.min(teto, Math.max(1, inteiro)) as NivelJogo;
}

/** Travas da turma: `niveis_jogos[slug]` vale mais que `nivel_jogos` (todos os jogos). */
export interface TravasDaTurma {
  nivel_jogos: number | null;
  niveis_jogos: Record<string, number> | null;
}

export function travaDoJogo(
  travas: TravasDaTurma | null,
  slug: string,
): NivelJogo | null {
  if (!travas) return null;
  const porJogo = travas.niveis_jogos?.[slug];
  if (ehNivelJogo(porJogo)) return porJogo;
  return ehNivelJogo(travas.nivel_jogos) ? travas.nivel_jogos : null;
}

/** Nível da próxima partida: a trava da turma ou o nível do aluno, sempre dentro da faixa. */
export function dificuldadeDaPartida(
  nivelDoAluno: number | null,
  faixa: FaixaEtaria,
  trava: NivelJogo | null,
): DificuldadePartida {
  const base = nivelDoAluno ?? nivelInicial(faixa);
  return {
    nivel: limitarNivel(trava ?? base, faixa),
    faixa,
    travado: trava !== null,
  };
}

export interface PartidaNoHistorico {
  /** `arcade_run.id`: a mesma partida nunca entra duas vezes. */
  run: number;
  /** Acerto da partida, 0 a 100 (sem bônus de combo). */
  acerto: number;
  /** Nível em que a partida foi jogada. */
  nivel: NivelJogo;
}

export interface EstadoNivel {
  nivel: NivelJogo;
  historico: PartidaNoHistorico[];
}

export interface PartidaConcluida extends DificuldadePartida {
  run: number;
  acerto: number;
}

export interface ResultadoAdaptacao {
  estado: EstadoNivel;
  anterior: NivelJogo;
  subiu: boolean;
  desceu: boolean;
  /** A partida já estava no histórico (reprocessamento): nada mudou. */
  repetida: boolean;
}

function acertoValido(acerto: number): number {
  if (!Number.isFinite(acerto)) return 0;
  return Math.min(100, Math.max(0, Math.round(acerto)));
}

/** Partidas seguidas, das mais recentes para trás, jogadas no nível indicado. */
export function partidasSeguidasNoNivel(
  historico: PartidaNoHistorico[],
  nivel: NivelJogo,
): number {
  let total = 0;
  for (let i = historico.length - 1; i >= 0; i--) {
    if (historico[i].nivel !== nivel) break;
    total++;
  }
  return total;
}

export function mediaDeAcerto(historico: PartidaNoHistorico[]): number {
  if (!historico.length) return 0;
  return (
    historico.reduce((soma, partida) => soma + partida.acerto, 0) /
    historico.length
  );
}

/**
 * Aplica uma partida concluída ao nível do aluno naquele jogo. Idempotente: a mesma
 * partida (`run`) não entra duas vezes. Sem estado, começa no nível inicial da faixa.
 */
export function aplicarPartida(
  estado: EstadoNivel | null,
  partida: PartidaConcluida,
): ResultadoAdaptacao {
  const faixa = partida.faixa;
  const atual: EstadoNivel = estado
    ? {
        nivel: limitarNivel(estado.nivel, faixa),
        historico: [...estado.historico],
      }
    : { nivel: nivelInicial(faixa), historico: [] };
  const anterior = atual.nivel;
  if (atual.historico.some((item) => item.run === partida.run))
    return {
      estado: atual,
      anterior,
      subiu: false,
      desceu: false,
      repetida: true,
    };
  atual.historico.push({
    run: partida.run,
    acerto: acertoValido(partida.acerto),
    nivel: limitarNivel(partida.nivel, faixa),
  });
  atual.historico = atual.historico.slice(-JANELA_DE_PARTIDAS);
  // Travado: registra a partida, mas o nível do aluno não muda.
  if (
    !partida.travado &&
    partidasSeguidasNoNivel(atual.historico, atual.nivel) >=
      MIN_PARTIDAS_NO_NIVEL
  ) {
    const media = mediaDeAcerto(atual.historico);
    if (media >= ACERTO_PARA_SUBIR)
      atual.nivel = limitarNivel(atual.nivel + 1, faixa);
    else if (media <= ACERTO_PARA_DESCER)
      atual.nivel = limitarNivel(atual.nivel - 1, faixa);
  }
  return {
    estado: atual,
    anterior,
    subiu: atual.nivel > anterior,
    desceu: atual.nivel < anterior,
    repetida: false,
  };
}

/** Histórico lido do banco (JSON): descarta entradas malformadas. */
export function historicoValido(valor: unknown): PartidaNoHistorico[] {
  const lista: unknown[] = Array.isArray(valor) ? (valor as unknown[]) : [];
  return lista
    .filter(
      (item): item is PartidaNoHistorico =>
        !!item &&
        typeof item === 'object' &&
        Number.isInteger((item as PartidaNoHistorico).run) &&
        Number.isFinite((item as PartidaNoHistorico).acerto) &&
        ehNivelJogo((item as PartidaNoHistorico).nivel),
    )
    .slice(-JANELA_DE_PARTIDAS);
}

/** O que o aluno vê: "Nível 2 · Médio". */
export function rotuloDoNivel(nivel: NivelJogo): string {
  return `Nível ${nivel} · ${NOME_DO_NIVEL[nivel]}`;
}
