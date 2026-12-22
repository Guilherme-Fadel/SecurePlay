import type { DataSource } from 'typeorm';
import {
  agregarBncc,
  type LinhaBncc,
  type MarcaBncc,
  type NumerosDaAula,
} from './bncc.regras';

type Linha = Record<string, unknown>;
const num = (valor: unknown) => Number(valor ?? 0) || 0;
const texto = (valor: unknown) => (typeof valor === 'string' ? valor : '');

/** Filtro dos alunos contados, sobre o alias `u` de `usuario` (sem nomes na saída). */
export interface FiltroAlunos {
  sql: string;
  params: unknown[];
}

export interface EscopoBncc {
  /** Turmas cujas jornadas entram no relatório. */
  turmaIds: number[];
  alunos: FiltroAlunos;
  /**
   * Período das conclusões e dos quizzes (relatório da escola). Os limites já
   * vêm no fuso de Brasília (`janelaDeMeses`); a conexão também usa -03:00.
   * Sem período: tudo até agora (painel da turma).
   */
  periodo?: { inicio: Date; fim: Date };
}

/** Alunos de turma com acesso ativo e conta não anonimizada (turma e plataforma). */
export const ALUNOS_ATIVOS: FiltroAlunos = {
  sql: "u.role = 'user' AND u.active = 1 AND u.anonimizado_em IS NULL",
  params: [],
};

/**
 * Seção "BNCC" dos relatórios (R8): para cada habilidade marcada nas aulas da
 * jornada das turmas, quantas aulas, a conclusão dos alunos e o acerto médio nos
 * quizzes dessas aulas. Quatro leituras agregadas no banco, sem travas; nenhuma
 * devolve id ou nome de aluno.
 */
export async function relatorioBncc(
  source: Pick<DataSource, 'query'>,
  escopo: EscopoBncc,
): Promise<LinhaBncc[]> {
  if (!escopo.turmaIds.length) return [];
  const marcas = (
    await source.query<Linha[]>(
      `SELECT DISTINCT tm.turma_id, a.id AS aula_id, h.id AS habilidade_id, h.codigo, h.descricao, h.eixo
         FROM turma_modulo tm
         JOIN modulo m ON m.id = tm.modulo_id AND m.active = 1
         JOIN aula a ON a.modulo_id = m.id AND a.active = 1 AND a.versao_publicada_id IS NOT NULL
         JOIN aula_bncc ab ON ab.aula_versao_id = a.versao_publicada_id
         JOIN bncc_habilidade h ON h.id = ab.habilidade_id
        WHERE tm.turma_id IN (?)`,
      [escopo.turmaIds],
    )
  ).map(
    (row): MarcaBncc => ({
      turmaId: num(row.turma_id),
      aulaId: num(row.aula_id),
      habilidadeId: num(row.habilidade_id),
      codigo: texto(row.codigo),
      descricao: texto(row.descricao),
      eixo: texto(row.eixo),
    }),
  );
  if (!marcas.length) return [];
  const turmaIds = [...new Set(marcas.map((m) => m.turmaId))];
  const aulaIds = [...new Set(marcas.map((m) => m.aulaId))];
  const { sql: alunos, params: pAlunos } = escopo.alunos;
  const periodo = escopo.periodo;
  const nota = `CAST(JSON_EXTRACT(ac.result, '$.score') AS DECIMAL(6,2))`;
  const [contagem, concluidas, quizzes] = await Promise.all([
    source.query<Linha[]>(
      `SELECT ta.turma_id, COUNT(*) AS alunos
         FROM turma_aluno ta JOIN usuario u ON u.id = ta.usuario_id
        WHERE ta.turma_id IN (?) AND ${alunos}
        GROUP BY ta.turma_id`,
      [turmaIds, ...pAlunos],
    ),
    source.query<Linha[]>(
      `SELECT ta.turma_id, ua.aula_id, COUNT(*) AS concluiram
         FROM usuario_aula ua
         JOIN turma_aluno ta ON ta.usuario_id = ua.usuario_id
         JOIN usuario u ON u.id = ua.usuario_id
        WHERE ta.turma_id IN (?) AND ua.aula_id IN (?) AND ua.completed = 1 AND ${alunos}
          ${periodo ? 'AND ua.completed_at >= ? AND ua.completed_at <= ?' : ''}
        GROUP BY ta.turma_id, ua.aula_id`,
      [
        turmaIds,
        aulaIds,
        ...pAlunos,
        ...(periodo ? [periodo.inicio, periodo.fim] : []),
      ],
    ),
    source.query<Linha[]>(
      `SELECT ta.turma_id, ac.activity_id AS aula_id, COUNT(${nota}) AS total, SUM(${nota}) AS soma
         FROM activity_completion ac
         JOIN turma_aluno ta ON ta.usuario_id = ac.usuario_id
         JOIN usuario u ON u.id = ac.usuario_id
        WHERE ta.turma_id IN (?) AND ac.activity_type = 'lesson_quiz' AND ac.activity_id IN (?) AND ${alunos}
          ${periodo ? 'AND ac.created_at >= ? AND ac.created_at <= ?' : ''}
        GROUP BY ta.turma_id, ac.activity_id`,
      [
        turmaIds,
        aulaIds,
        ...pAlunos,
        ...(periodo ? [periodo.inicio, periodo.fim] : []),
      ],
    ),
  ]);
  const numeros = new Map<string, NumerosDaAula>();
  const doPar = (row: Linha) => {
    const turmaId = num(row.turma_id);
    const aulaId = num(row.aula_id);
    const k = `${turmaId}:${aulaId}`;
    const atual = numeros.get(k) ?? {
      turmaId,
      aulaId,
      concluiram: 0,
      quizzes: 0,
      quizSoma: 0,
    };
    numeros.set(k, atual);
    return atual;
  };
  for (const row of concluidas) doPar(row).concluiram += num(row.concluiram);
  for (const row of quizzes) {
    const par = doPar(row);
    par.quizzes += num(row.total);
    par.quizSoma += num(row.soma);
  }
  return agregarBncc(
    marcas,
    [...numeros.values()],
    new Map(contagem.map((row) => [num(row.turma_id), num(row.alunos)])),
  );
}
