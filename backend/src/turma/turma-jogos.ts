import { BadRequestException } from '@nestjs/common';
import {
  FaixaEtaria,
  JOGOS_COM_NIVEL,
  NivelJogo,
  ehFaixaEtaria,
  ehJogoComNivel,
  ehNivelJogo,
  faixaOuPadrao,
  tetoDaFaixa,
} from '../arcade/nivel/nivel-regras';
import type { Turma } from './entities/turma.entity';

/** Configuração dos jogos da turma (J8) mostrada no console. */
export interface JogosDaTurma {
  faixa_etaria: FaixaEtaria;
  /** Nível travado para todos os jogos; `null` = automático. */
  nivel_jogos: NivelJogo | null;
  /** Nível travado por jogo; jogo ausente segue `nivel_jogos`. */
  niveis_jogos: Partial<Record<(typeof JOGOS_COM_NIVEL)[number], NivelJogo>>;
}

/** Formulário da turma (gestão): faixa e trava dos jogos são opcionais (ausente = mantém). */
export interface DadosTurma {
  nome: string;
  ano_letivo: number;
  faixa_etaria?: string;
  nivel_jogos?: number | null;
}

export const NIVEL_ACIMA_DA_FAIXA =
  'Turmas de 6 a 8 anos jogam até o nível Médio';

function lerJson(valor: unknown): unknown {
  if (typeof valor !== 'string') return valor;
  try {
    return JSON.parse(valor) as unknown;
  } catch {
    return null;
  }
}

export function jogosDaTurma(turma: Turma): JogosDaTurma {
  const faixa = faixaOuPadrao(turma.faixa_etaria);
  const teto = tetoDaFaixa(faixa);
  const nivel = Number(turma.nivel_jogos);
  const salvos = lerJson(turma.niveis_jogos);
  const niveis: JogosDaTurma['niveis_jogos'] = {};
  if (salvos && typeof salvos === 'object' && !Array.isArray(salvos))
    for (const [slug, valor] of Object.entries(salvos))
      if (ehJogoComNivel(slug) && ehNivelJogo(valor))
        niveis[slug] = Math.min(valor, teto) as NivelJogo;
  return {
    faixa_etaria: faixa,
    nivel_jogos: ehNivelJogo(nivel)
      ? (Math.min(nivel, teto) as NivelJogo)
      : null,
    niveis_jogos: niveis,
  };
}

export function validarFaixa(valor: unknown): FaixaEtaria {
  if (!ehFaixaEtaria(valor))
    throw new BadRequestException('Escolha a faixa etária da turma');
  return valor;
}

/** `null` destrava; nível acima do teto da faixa é recusado (não corrigido em silêncio). */
export function validarNivel(
  valor: unknown,
  faixa: FaixaEtaria,
): NivelJogo | null {
  if (valor === null) return null;
  if (!ehNivelJogo(valor))
    throw new BadRequestException('Nível dos jogos inválido');
  if (valor > tetoDaFaixa(faixa))
    throw new BadRequestException(NIVEL_ACIMA_DA_FAIXA);
  return valor;
}

/** Travas por jogo: só slugs conhecidos; `null` tira a trava daquele jogo. */
export function validarNiveisPorJogo(
  valor: unknown,
  faixa: FaixaEtaria,
): JogosDaTurma['niveis_jogos'] {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor))
    throw new BadRequestException('Níveis por jogo inválidos');
  const resultado: JogosDaTurma['niveis_jogos'] = {};
  for (const [slug, nivel] of Object.entries(
    valor as Record<string, unknown>,
  )) {
    if (!ehJogoComNivel(slug))
      throw new BadRequestException('Jogo desconhecido nos níveis por jogo');
    const validado = validarNivel(nivel, faixa);
    if (validado !== null) resultado[slug] = validado;
  }
  return resultado;
}

/**
 * Aplica faixa e travas na turma. Ao passar a turma para 6 a 8 anos, travas por jogo no
 * Difícil descem para o Médio (o teto da faixa); a trava geral é validada.
 */
export function aplicarJogos(
  turma: Turma,
  mudanca: {
    faixa_etaria?: unknown;
    nivel_jogos?: unknown;
    niveis_jogos?: unknown;
  },
): JogosDaTurma {
  const atual = jogosDaTurma(turma);
  const faixa =
    mudanca.faixa_etaria === undefined
      ? atual.faixa_etaria
      : validarFaixa(mudanca.faixa_etaria);
  const nivel =
    mudanca.nivel_jogos === undefined
      ? atual.nivel_jogos === null
        ? null
        : validarNivel(Math.min(atual.nivel_jogos, tetoDaFaixa(faixa)), faixa)
      : validarNivel(mudanca.nivel_jogos, faixa);
  const niveis =
    mudanca.niveis_jogos === undefined
      ? Object.fromEntries(
          Object.entries(atual.niveis_jogos).map(([slug, valor]) => [
            slug,
            Math.min(valor, tetoDaFaixa(faixa)),
          ]),
        )
      : validarNiveisPorJogo(mudanca.niveis_jogos, faixa);
  turma.faixa_etaria = faixa;
  turma.nivel_jogos = nivel;
  turma.niveis_jogos = Object.keys(niveis).length ? niveis : null;
  return jogosDaTurma(turma);
}
