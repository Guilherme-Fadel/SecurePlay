import { DIA_MS, EscopoPainel, num } from './painel-consultas';

/** Leituras que só fazem sentido dentro de uma instituição ou na plataforma. */

export async function turmasDaInstituicao(e: EscopoPainel, inicio: Date) {
  const ev = e.eventos(inicio);
  const rows = await e.linhas(
    `SELECT t.id, t.nome, t.ano_letivo AS anoLetivo,
            COUNT(u.id) AS alunos,
            COUNT(ev.usuario_id) AS ativos,
            COALESCE(SUM(ev.aulas), 0) AS aulas
       FROM turma t
       LEFT JOIN turma_aluno ta ON ta.turma_id = t.id
       LEFT JOIN usuario u ON u.id = ta.usuario_id AND ${e.alunos}
       LEFT JOIN (
         SELECT e.usuario_id, SUM(e.tipo = 'aula') AS aulas
           FROM (${ev.sql}) e WHERE e.tipo <> 'checkin'
          GROUP BY e.usuario_id
       ) ev ON ev.usuario_id = u.id
      WHERE t.empresa_id = ? AND t.ativa = 1
      GROUP BY t.id, t.nome, t.ano_letivo
      ORDER BY t.ano_letivo DESC, t.nome ASC`,
    [...e.p(), ...ev.params, e.empresaId],
  );
  return rows.map((row) => ({
    id: num(row.id),
    nome: typeof row.nome === 'string' ? row.nome : '',
    anoLetivo: num(row.anoLetivo),
    alunos: num(row.alunos),
    ativos: num(row.ativos),
    aulas: num(row.aulas),
  }));
}

export async function alunosSemTurma(e: EscopoPainel) {
  const [row] = await e.linhas(
    `SELECT COUNT(*) AS total FROM usuario u
       LEFT JOIN turma_aluno ta ON ta.usuario_id = u.id
      WHERE ${e.alunos} AND ta.usuario_id IS NULL`,
    e.p(),
  );
  return num(row?.total);
}

/** Turmas ativas que ainda não têm nenhum professor vinculado. */
export async function turmasSemProfessor(e: EscopoPainel) {
  const [row] = await e.linhas(
    `SELECT COUNT(*) AS total FROM turma t
      WHERE t.empresa_id = ? AND t.ativa = 1
        AND NOT EXISTS (SELECT 1 FROM turma_professor tp WHERE tp.turma_id = t.id)`,
    [e.empresaId],
  );
  return num(row?.total);
}

/** Alunos sem sinal há 14 dias ou mais (ou que nunca participaram), mais antigos primeiro. */
export async function alunosParaAcompanhar(e: EscopoPainel) {
  const rows = await e.linhas(
    `SELECT u.id, u.name AS nome, tu.nome AS turma, t.ultima
       FROM (${e.ultimaAtividade()}) t
       JOIN usuario u ON u.id = t.id
       LEFT JOIN turma_aluno ta ON ta.usuario_id = u.id
       LEFT JOIN turma tu ON tu.id = ta.turma_id
      WHERE t.ultima IS NULL OR t.ultima < ?
      ORDER BY (t.ultima IS NULL) ASC, t.ultima ASC, u.name ASC
      LIMIT 6`,
    [...e.p(), new Date(e.now.getTime() - 14 * DIA_MS)],
  );
  return rows.map((row) => ({
    id: num(row.id),
    nome: typeof row.nome === 'string' ? row.nome : '',
    turma: typeof row.turma === 'string' ? row.turma : null,
    ultimaAtividade:
      row.ultima instanceof Date ? row.ultima.toISOString() : null,
  }));
}

/** Instituições com mais alunos ativos nos últimos 7 dias. */
export async function instituicoesMaisAtivas(e: EscopoPainel) {
  const semana = new Date(e.now.getTime() - 7 * DIA_MS);
  const rows = await e.linhas(
    `SELECT em.id, em.nome, COUNT(u.id) AS alunos, COUNT(a.usuario_id) AS ativos
       FROM empresa em
       LEFT JOIN usuario u ON u.empresa_id = em.id AND ${e.alunos}
       LEFT JOIN (
         SELECT usuario_id FROM activity_completion
          WHERE activity_type <> 'checkin' AND created_at >= ? AND created_at <= ?
         UNION
         SELECT usuario_id FROM usuario_aula
          WHERE completed = 1 AND completed_at >= ? AND completed_at <= ?
       ) a ON a.usuario_id = u.id
      GROUP BY em.id, em.nome
      ORDER BY ativos DESC, alunos DESC, em.nome ASC
      LIMIT 8`,
    [semana, e.now, semana, e.now],
  );
  return rows.map((row) => ({
    id: num(row.id),
    nome: typeof row.nome === 'string' ? row.nome : '',
    alunos: num(row.alunos),
    ativos: num(row.ativos),
  }));
}
