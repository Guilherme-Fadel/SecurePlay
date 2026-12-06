import { EscopoPainel, type Linha } from '../../painel/painel-consultas';

/**
 * Leituras do relatório da instituição. Todas agregadas no banco, por mês
 * (`YYYY-MM` no fuso da conexão, -03:00 = Brasília) e por turma atual do
 * aluno (`turma_id` nulo = sem turma), e limitadas ao período pedido. Reusam
 * o escopo e os eventos da Visão geral (`EscopoPainel`): alunos com acesso
 * ativo da instituição. Somente leitura, sem travas.
 */
const MES = (coluna: string) => `DATE_FORMAT(${coluna}, '%Y-%m')`;

/** Conclusões por mês, turma e tipo (aulas, módulos, partidas, missões, quizzes) e o XP. */
export function eventosPorMesETurma(e: EscopoPainel, inicio: Date) {
  const ev = e.eventos(inicio);
  return e.linhas(
    `SELECT ${MES('e.quando')} AS mes, ta.turma_id, e.tipo, COUNT(*) AS total, SUM(e.xp) AS xp
       FROM (${ev.sql}) e
       LEFT JOIN turma_aluno ta ON ta.usuario_id = e.usuario_id
      GROUP BY mes, ta.turma_id, e.tipo`,
    ev.params,
  );
}

/** Alunos distintos com atividade por mês e turma e, com `mes = 'periodo'`, no período todo. */
export function ativosPorMesETurma(e: EscopoPainel, inicio: Date) {
  const ev = e.eventos(inicio);
  const fonte = `(${ev.sql}) e LEFT JOIN turma_aluno ta ON ta.usuario_id = e.usuario_id
      WHERE e.tipo <> 'checkin'`;
  return e.linhas(
    `SELECT ${MES('e.quando')} AS mes, ta.turma_id, COUNT(DISTINCT e.usuario_id) AS alunos
       FROM ${fonte} GROUP BY mes, ta.turma_id
     UNION ALL
     SELECT 'periodo' AS mes, ta.turma_id, COUNT(DISTINCT e.usuario_id) AS alunos
       FROM ${fonte} GROUP BY ta.turma_id`,
    [...ev.params, ...ev.params],
  );
}

/** Soma e quantidade das notas dos quizzes de aula (0 a 100), para a média ponderada. */
export function quizzesPorMesETurma(e: EscopoPainel, inicio: Date) {
  const nota = `CAST(JSON_EXTRACT(ac.result, '$.score') AS DECIMAL(6,2))`;
  return e.linhas(
    `SELECT ${MES('ac.created_at')} AS mes, ta.turma_id, COUNT(${nota}) AS total, SUM(${nota}) AS soma
       FROM activity_completion ac
       JOIN usuario u ON u.id = ac.usuario_id
       LEFT JOIN turma_aluno ta ON ta.usuario_id = u.id
      WHERE ${e.alunos} AND ac.activity_type = 'lesson_quiz'
        AND ac.created_at >= ? AND ac.created_at <= ?
      GROUP BY mes, ta.turma_id`,
    e.p(inicio, e.now),
  );
}

/** Certificados de módulo emitidos (e não revogados) no período. */
export function certificadosPorMesETurma(e: EscopoPainel, inicio: Date) {
  return e.linhas(
    `SELECT ${MES('c.emitido_em')} AS mes, ta.turma_id, COUNT(*) AS total
       FROM certificado c
       JOIN usuario u ON u.id = c.usuario_id
       LEFT JOIN turma_aluno ta ON ta.usuario_id = u.id
      WHERE ${e.alunos} AND c.revogado_em IS NULL
        AND c.emitido_em >= ? AND c.emitido_em <= ?
      GROUP BY mes, ta.turma_id`,
    e.p(inicio, e.now),
  );
}

/** Alunos com acesso por mês de criação da conta; antes do período vira `antes`. */
export function cadastradosPorMesETurma(e: EscopoPainel, inicio: Date) {
  return e.linhas(
    `SELECT CASE WHEN u.criado_em < ? THEN 'antes' ELSE ${MES('u.criado_em')} END AS mes,
            ta.turma_id, COUNT(*) AS total
       FROM usuario u
       LEFT JOIN turma_aluno ta ON ta.usuario_id = u.id
      WHERE ${e.alunos}
      GROUP BY mes, ta.turma_id`,
    [inicio, ...e.p()],
  );
}

/**
 * Tarefas do P7 com prazo vencido no período, por mês do prazo e turma: cada
 * aluno atual da turma conta uma vez por tarefa, com a mesma regra do
 * acompanhamento do professor (`tarefas-progresso.ts` e `statusNaTurma`).
 * Aula: conclusão em `usuario_aula`, mesmo antes da tarefa (sem data conta no
 * prazo). Jogo: primeira partida concluída do jogo desde o início da tarefa.
 */
export function tarefasPorMesETurma(e: EscopoPainel, inicio: Date) {
  return e.linhas(
    `SELECT ${MES('f.prazo')} AS mes, f.turma_id,
            SUM(f.feita IS NOT NULL AND f.feita <= f.prazo) AS no_prazo,
            SUM(f.feita > f.prazo) AS atrasadas,
            SUM(f.feita IS NULL) AS pendentes
       FROM (
         SELECT tt.turma_id, tt.prazo,
                CASE WHEN tt.tipo = 'aula' THEN (
                  SELECT COALESCE(ua.completed_at, tt.prazo) FROM usuario_aula ua
                   WHERE ua.usuario_id = u.id AND ua.aula_id = tt.aula_id AND ua.completed = 1
                   LIMIT 1
                ) ELSE (
                  SELECT MIN(r.submitted_at) FROM arcade_run r
                   WHERE r.usuario_id = u.id AND r.slug = tt.game_key AND r.completed = 1
                     AND r.submitted_at >= tt.comeca_em
                ) END AS feita
           FROM turma_tarefa tt
           JOIN turma t ON t.id = tt.turma_id
           JOIN turma_aluno ta ON ta.turma_id = tt.turma_id
           JOIN usuario u ON u.id = ta.usuario_id
          WHERE t.empresa_id = ? AND tt.status = 'aberta'
            AND tt.prazo >= ? AND tt.prazo <= ? AND ${e.alunos}
       ) f
      GROUP BY mes, f.turma_id`,
    [e.empresaId, inicio, e.now, ...e.p()],
  );
}

/** Desafios da semana já encerrados, pelo mês da segunda-feira da semana. */
export function desafiosPorMesETurma(
  e: EscopoPainel,
  inicioKey: string,
  hojeKey: string,
) {
  return e.linhas(
    `SELECT ${MES('d.semana_inicio')} AS mes, d.turma_id,
            SUM(d.status = 'concluido') AS batidos,
            SUM(d.status = 'nao_batido') AS nao_batidos
       FROM turma_desafio d
       JOIN turma t ON t.id = d.turma_id
      WHERE t.empresa_id = ? AND d.status IN ('concluido', 'nao_batido')
        AND d.semana_inicio >= ? AND d.semana_inicio <= ?
      GROUP BY mes, d.turma_id`,
    [e.empresaId, inicioKey, hojeKey],
  );
}

export function turmasAtivas(e: EscopoPainel): Promise<Linha[]> {
  return e.linhas(
    `SELECT t.id, t.nome, t.ano_letivo FROM turma t
      WHERE t.empresa_id = ? AND t.ativa = 1
      ORDER BY t.ano_letivo DESC, t.nome ASC, t.id ASC`,
    [e.empresaId],
  );
}
