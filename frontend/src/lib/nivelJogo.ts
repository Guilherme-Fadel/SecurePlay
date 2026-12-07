/**
 * Dificuldade adaptativa dos jogos (J8). O nível vem sempre do servidor: o aluno só vê
 * o nível ("Nível 2 · Médio") e uma mensagem positiva quando sobe. A turma tem a faixa
 * etária (6 a 8 anos vai até o Médio) e pode travar o nível de todos os jogos ou de um.
 */
export type NivelJogo = 1 | 2 | 3;
export type FaixaEtaria = '6-8' | '9-10';

export const NOME_DO_NIVEL: Record<NivelJogo, string> = { 1: 'Fácil', 2: 'Médio', 3: 'Difícil' };

export const FAIXAS_ETARIAS: ReadonlyArray<{ value: FaixaEtaria; label: string }> = [
  { value: '6-8', label: '6 a 8 anos' },
  { value: '9-10', label: '9 a 10 anos' },
];

/** Jogos com nível, na ordem do baralho. */
export const JOGOS_COM_NIVEL: ReadonlyArray<{ slug: string; titulo: string }> = [
  { slug: 'quiz-relampago', titulo: 'Quiz Relâmpago' },
  { slug: 'caca-phishing', titulo: 'Detetives de Mensagens' },
  { slug: 'classificacao-dados', titulo: 'Escudos dos Segredos' },
  { slug: 'termotech', titulo: 'Palavra Secreta' },
];

export function ehNivelJogo(valor: unknown): valor is NivelJogo {
  return valor === 1 || valor === 2 || valor === 3;
}

export function rotuloDoNivel(nivel: NivelJogo): string {
  return `Nível ${nivel} · ${NOME_DO_NIVEL[nivel]}`;
}

/** Níveis que a turma pode travar: 6 a 8 anos vai até o Médio. */
export function niveisDaFaixa(faixa: FaixaEtaria): NivelJogo[] {
  return faixa === '6-8' ? [1, 2] : [1, 2, 3];
}

/** Valor do select: 'auto' (ou 'turma', no ajuste por jogo) = sem trava. */
export function nivelDoSelect(valor: string): NivelJogo | null {
  const numero = Number(valor);
  return ehNivelJogo(numero) ? numero : null;
}

/** Trava acima do teto da nova faixa desce para o maior nível permitido. */
export function nivelNaFaixa(nivel: NivelJogo | null, faixa: FaixaEtaria): NivelJogo | null {
  if (nivel === null) return null;
  const permitidos = niveisDaFaixa(faixa);
  return permitidos.includes(nivel) ? nivel : permitidos[permitidos.length - 1];
}

/** Nível que o servidor mandou (catálogo, início ou resultado da partida). */
export interface NivelVisivel {
  nivel: NivelJogo;
  nome?: string;
}

/** Só mensagem positiva: ao descer, o aluno simplesmente joga no nível novo. */
export function mensagemDeSubida(resultado?: { nivel: number; subiu: boolean } | null): string | null {
  if (!resultado?.subiu || !ehNivelJogo(resultado.nivel)) return null;
  return `Você subiu para o ${rotuloDoNivel(resultado.nivel)}! Os próximos desafios vão ficar ainda mais legais.`;
}
