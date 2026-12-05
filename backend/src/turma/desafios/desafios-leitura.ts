import { NotFoundException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { ArcadeGame } from '../../arcade/entities/arcade-game.entity';
import { Turma } from '../entities/turma.entity';
import { alunosAtivos } from '../tarefas/tarefas-progresso';
import { jogosDaEscola } from '../tarefas/tarefas-leitura';
import { TurmaDesafio } from './turma-desafio.entity';
import {
  META_MAX,
  META_MIN,
  SituacaoDesafio,
  TETO_POR_ALUNO,
  contribuicao,
  limitesDaSemana,
  metaSugerida,
  percentual,
  podeCancelar,
  podeEditarMeta,
  rotuloDaSemana,
  semanasDisponiveis,
  situacaoDe,
} from './desafios-regras';
import { ProgressoDesafio } from './desafios-progresso';

export const DESAFIO_NAO_ENCONTRADO = 'Desafio não encontrado';
const TOP_CONTRIBUICOES = 10;

export interface OpcoesDeDesafio {
  jogos: Array<{ game_key: string; titulo: string }>;
  semanas: Array<{
    semana_inicio: string;
    rotulo: string;
    comeca_em: string;
    termina_em: string;
    atual: boolean;
    ocupada: boolean;
  }>;
  alunos_ativos: number;
  meta_sugerida: number;
  meta_min: number;
  meta_max: number;
  teto_por_aluno: number;
}

/** Contribuição de um aluno, só para a gestão (nome real pela regra S10). */
export interface Contribuicao {
  id: number;
  name: string;
  nickname: string | null;
  partidas: number;
  contam: number;
}

export interface ProgressoResumo {
  total: number;
  meta: number;
  percentual: number;
  alunos_ativos: number | null;
  alunos_que_jogaram: number | null;
}

export interface DesafioResumo {
  id: number;
  game_key: string;
  jogo_nome: string;
  meta: number;
  semana_inicio: string;
  comeca_em: string;
  /** Fim exclusivo (segunda seguinte 00:00 de Brasília). */
  termina_em: string;
  status: TurmaDesafio['status'];
  situacao: SituacaoDesafio;
  concluido_em: string | null;
  progresso: ProgressoResumo;
  pode_editar: boolean;
  pode_cancelar: boolean;
}

/** Sempre pela turma já autorizada: id de desafio de outra turma responde 404. */
export async function carregarDesafio(
  manager: EntityManager,
  turmaId: number,
  desafioId: number,
  lock = false,
): Promise<TurmaDesafio> {
  const desafio = await manager.getRepository(TurmaDesafio).findOne({
    where: { id: desafioId, turma_id: turmaId },
    ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
  });
  if (!desafio) throw new NotFoundException(DESAFIO_NAO_ENCONTRADO);
  return desafio;
}

export async function nomesDosJogos(
  manager: EntityManager,
  slugs: string[],
): Promise<Map<string, string>> {
  const unicos = [...new Set(slugs)];
  if (!unicos.length) return new Map();
  const jogos = await manager.getRepository(ArcadeGame).find({
    select: { slug: true, title: true },
    where: { slug: In(unicos) },
  });
  return new Map(jogos.map((jogo) => [jogo.slug, jogo.title]));
}

/**
 * Resumo para a gestão. Desafio fechado usa o total gravado no fechamento;
 * em andamento usa o progresso ao vivo (quando informado).
 */
export function montarResumo(
  desafio: TurmaDesafio,
  jogos: Map<string, string>,
  aoVivo: ProgressoDesafio | null,
  agora: Date,
): DesafioResumo {
  const total = aoVivo?.total ?? desafio.total_final ?? 0;
  return {
    id: desafio.id,
    game_key: desafio.game_key,
    jogo_nome: jogos.get(desafio.game_key) ?? 'Jogo',
    meta: desafio.meta,
    semana_inicio: desafio.semana_inicio,
    comeca_em: desafio.comeca_em.toISOString(),
    termina_em: desafio.termina_em.toISOString(),
    status: desafio.status,
    situacao: situacaoDe(desafio, agora),
    concluido_em: desafio.concluido_em?.toISOString() ?? null,
    progresso: {
      total,
      meta: desafio.meta,
      percentual: percentual(total, desafio.meta),
      alunos_ativos: aoVivo?.alunos_ativos ?? null,
      alunos_que_jogaram: aoVivo?.alunos_que_jogaram ?? null,
    },
    pode_editar: podeEditarMeta(desafio, agora),
    pode_cancelar: podeCancelar(desafio, agora),
  };
}

/** Jogos liberados, semanas que podem ser escolhidas e meta sugerida (2 por aluno ativo). */
export async function opcoesDaTurma(
  manager: EntityManager,
  turma: Turma,
  agora: Date,
): Promise<OpcoesDeDesafio> {
  const semanas = semanasDisponiveis(agora);
  const [jogos, alunos, ocupadas] = await Promise.all([
    jogosDaEscola(manager, turma.empresa_id),
    alunosAtivos(manager, turma.id, turma.empresa_id),
    manager.getRepository(TurmaDesafio).find({
      select: { semana_ativa: true },
      where: { turma_id: turma.id, semana_ativa: In(semanas) },
    }),
  ]);
  const tomadas = new Set(ocupadas.map((d) => d.semana_ativa));
  return {
    jogos: jogos.map((jogo) => ({ game_key: jogo.slug, titulo: jogo.title })),
    semanas: semanas.map((semana, indice) => {
      const { inicio, fim } = limitesDaSemana(semana);
      return {
        semana_inicio: semana,
        rotulo: rotuloDaSemana(semana),
        comeca_em: inicio.toISOString(),
        termina_em: fim.toISOString(),
        atual: indice === 0,
        ocupada: tomadas.has(semana),
      };
    }),
    alunos_ativos: alunos.length,
    meta_sugerida: metaSugerida(alunos.length),
    meta_min: META_MIN,
    meta_max: META_MAX,
    teto_por_aluno: TETO_POR_ALUNO,
  };
}

/** Os 10 alunos ativos que mais jogaram no desafio (só para a gestão). */
export async function maioresContribuicoes(
  manager: EntityManager,
  turma: Turma,
  porAluno: Map<number, number>,
): Promise<Contribuicao[]> {
  if (!porAluno.size) return [];
  const alunos = await alunosAtivos(manager, turma.id, turma.empresa_id);
  return alunos
    .filter((aluno) => (porAluno.get(aluno.id) ?? 0) > 0)
    .map((aluno) => {
      const partidas = porAluno.get(aluno.id) ?? 0;
      return {
        id: aluno.id,
        name: aluno.name,
        nickname: aluno.nickname,
        partidas,
        contam: contribuicao(partidas),
      };
    })
    .sort((a, b) => b.partidas - a.partidas || a.name.localeCompare(b.name))
    .slice(0, TOP_CONTRIBUICOES);
}
