import { EntityManager, IsNull, LessThan, MoreThanOrEqual } from 'typeorm';
import { TurmaModulo } from '../turma/entities/turma-modulo.entity';
import { TurmaTarefa } from '../turma/tarefas/turma-tarefa.entity';
import { conclusoes } from '../turma/tarefas/tarefas-progresso';
import { carregarAlvos, tituloDe } from '../turma/tarefas/tarefas-leitura';
import { nomesDosJogos } from '../turma/desafios/desafios-leitura';
import { Certificado } from '../certificado/certificado.entity';
import type { AlunoDoResponsavel } from './responsaveis-dados';

/**
 * Leituras do relatório do responsável (R6): só do próprio aluno. Títulos de
 * módulos, aulas, jogos e tarefas, números e códigos de certificado; nada de
 * colegas, e-mail ou telefone.
 */

const MODULOS_MAX = 30;
const ULTIMAS_AULAS = 8;
const JOGOS_DIAS = 30;
const JOGOS_MAX = 10;
const DIA_MS = 24 * 60 * 60 * 1000;

export interface ModuloNoRelatorio {
  titulo: string;
  concluidas: number;
  total: number;
  percentual: number;
}

/** Módulos da jornada da turma (na ordem dela) ou, sem jornada, os módulos ativos. */
export async function progressoPorModulo(
  manager: EntityManager,
  aluno: AlunoDoResponsavel,
): Promise<ModuloNoRelatorio[]> {
  const linhas = await manager.query<
    Array<{
      modulo_id: number | string;
      titulo: string;
      ordem: number | string | null;
      total: number | string;
      feitas: number | string | null;
    }>
  >(
    `SELECT a.modulo_id AS modulo_id, m.title AS titulo, m.\`order\` AS ordem,
      COUNT(a.id) AS total, COUNT(ua.id) AS feitas
     FROM aula a
     INNER JOIN modulo m ON m.id = a.modulo_id AND m.active = TRUE
     LEFT JOIN usuario_aula ua
       ON ua.aula_id = a.id AND ua.usuario_id = ? AND ua.completed = TRUE
     WHERE a.active = TRUE
     GROUP BY a.modulo_id, m.title, m.\`order\``,
    [aluno.id],
  );
  const jornada = aluno.turma
    ? await manager.getRepository(TurmaModulo).find({
        where: { turma_id: aluno.turma.id },
        order: { posicao: 'ASC' },
      })
    : [];
  const posicao = new Map(jornada.map((m, i) => [m.modulo_id, i]));
  return linhas
    .map((linha) => ({
      id: Number(linha.modulo_id),
      ordem: Number(linha.ordem ?? 0),
      titulo: String(linha.titulo),
      total: Number(linha.total),
      concluidas: Math.min(Number(linha.feitas ?? 0), Number(linha.total)),
    }))
    .filter((m) => m.total > 0 && (!posicao.size || posicao.has(m.id)))
    .sort((a, b) =>
      posicao.size
        ? posicao.get(a.id)! - posicao.get(b.id)!
        : a.ordem - b.ordem || a.id - b.id,
    )
    .slice(0, MODULOS_MAX)
    .map((m) => ({
      titulo: m.titulo,
      concluidas: m.concluidas,
      total: m.total,
      percentual: Math.round((m.concluidas / m.total) * 100),
    }));
}

export interface AulaNoRelatorio {
  titulo: string;
  modulo: string;
  concluida_em: string | null;
}

export async function ultimasAulas(
  manager: EntityManager,
  alunoId: number,
): Promise<AulaNoRelatorio[]> {
  const linhas = await manager.query<
    Array<{
      titulo: string;
      modulo: string;
      concluida_em: Date | string | null;
    }>
  >(
    `SELECT a.title AS titulo, m.title AS modulo, ua.completed_at AS concluida_em
     FROM usuario_aula ua
     INNER JOIN aula a ON a.id = ua.aula_id
     INNER JOIN modulo m ON m.id = a.modulo_id
     WHERE ua.usuario_id = ? AND ua.completed = TRUE
     ORDER BY ua.completed_at IS NULL, ua.completed_at DESC, ua.id DESC
     LIMIT ${ULTIMAS_AULAS}`,
    [alunoId],
  );
  return linhas.map((linha) => ({
    titulo: String(linha.titulo),
    modulo: String(linha.modulo),
    concluida_em: linha.concluida_em
      ? new Date(linha.concluida_em).toISOString()
      : null,
  }));
}

export interface JogoNoRelatorio {
  titulo: string;
  partidas: number;
}

/** Partidas concluídas por jogo nos últimos 30 dias. */
export async function jogosRecentes(
  manager: EntityManager,
  alunoId: number,
  agora: Date,
): Promise<{ dias: number; jogos: JogoNoRelatorio[] }> {
  const linhas = await manager.query<
    Array<{ slug: string; partidas: number | string }>
  >(
    `SELECT slug, COUNT(*) AS partidas FROM arcade_run
     WHERE usuario_id = ? AND completed = 1 AND submitted_at >= ?
     GROUP BY slug ORDER BY partidas DESC, slug ASC LIMIT ${JOGOS_MAX}`,
    [alunoId, new Date(agora.getTime() - JOGOS_DIAS * DIA_MS)],
  );
  const nomes = await nomesDosJogos(
    manager,
    linhas.map((linha) => linha.slug),
  );
  return {
    dias: JOGOS_DIAS,
    jogos: linhas.map((linha) => ({
      titulo: nomes.get(linha.slug) ?? 'Jogo',
      partidas: Number(linha.partidas),
    })),
  };
}

export interface CertificadoNoRelatorio {
  modulo: string;
  concluido_em: string;
  codigo: string;
}

export async function certificadosValidos(
  manager: EntityManager,
  alunoId: number,
): Promise<CertificadoNoRelatorio[]> {
  const lista = await manager.getRepository(Certificado).find({
    where: { usuario_id: alunoId, revogado_em: IsNull() },
    order: { concluido_em: 'DESC', id: 'DESC' },
    take: 50,
  });
  return lista.map((c) => ({
    modulo: c.modulo_titulo,
    concluido_em: new Date(c.concluido_em).toISOString(),
    codigo: c.codigo,
  }));
}

export interface TarefaNoRelatorio {
  titulo: string;
  prazo: string;
  situacao: 'feita' | 'pendente' | 'atrasada';
  feita_em: string | null;
}

/**
 * Tarefas da turma com prazo entre 30 dias atrás e os próximos 30 dias, já
 * começadas, com a situação do aluno. Só títulos e prazos; nada de colegas.
 */
export async function tarefasDoAluno(
  manager: EntityManager,
  aluno: AlunoDoResponsavel,
  agora: Date,
): Promise<TarefaNoRelatorio[]> {
  if (!aluno.turma) return [];
  const tarefas = (
    await manager.getRepository(TurmaTarefa).find({
      where: {
        turma_id: aluno.turma.id,
        status: 'aberta',
        comeca_em: LessThan(agora),
        prazo: MoreThanOrEqual(new Date(agora.getTime() - 30 * DIA_MS)),
      },
      order: { prazo: 'DESC', id: 'DESC' },
      take: 60,
    })
  ).filter((t) => t.prazo.getTime() <= agora.getTime() + 30 * DIA_MS);
  if (!tarefas.length) return [];
  const [feitas, alvos] = await Promise.all([
    conclusoes(manager, tarefas, [aluno.id]),
    carregarAlvos(manager, tarefas),
  ]);
  return tarefas.slice(0, 20).map((tarefa) => {
    const feitaEm = feitas.get(tarefa.id)?.get(aluno.id) ?? null;
    return {
      titulo: tituloDe(tarefa, alvos),
      prazo: tarefa.prazo.toISOString(),
      situacao: feitaEm
        ? 'feita'
        : tarefa.prazo <= agora
          ? 'atrasada'
          : 'pendente',
      feita_em: feitaEm && feitaEm.getTime() > 0 ? feitaEm.toISOString() : null,
    };
  });
}
