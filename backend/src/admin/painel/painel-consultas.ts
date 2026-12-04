import { DataSource } from 'typeorm';
import { Role } from '../../auth/roles.enum';

export const DIA_MS = 24 * 60 * 60 * 1000;
export type Linha = Record<string, unknown>;

export const num = (value: unknown): number => Number(value ?? 0) || 0;
const texto = (value: unknown): string =>
  typeof value === 'string' ? value : num(value).toString();

/**
 * Escopo das consultas: alunos (role user) com acesso ativo, de uma
 * instituição (`empresaId`) ou da plataforma inteira. `alunos` filtra o alias
 * `u` e `p()` prefixa o parâmetro da instituição quando houver.
 */
export class EscopoPainel {
  readonly alunos: string;

  constructor(
    readonly source: DataSource,
    readonly empresaId: number | undefined,
    readonly now: Date,
  ) {
    this.alunos = `u.role = '${Role.USER}' AND u.active = 1${empresaId === undefined ? '' : ' AND u.empresa_id = ?'}`;
  }

  get plataforma() {
    return this.empresaId === undefined;
  }

  p(...rest: unknown[]): unknown[] {
    return this.plataforma ? rest : [this.empresaId, ...rest];
  }

  async linhas(sql: string, params: unknown[]): Promise<Linha[]> {
    return this.source.query<Linha[]>(sql, params);
  }

  /**
   * Eventos datados do escopo desde `desde`: conclusões registradas
   * (missões, jogos, quizzes, módulos, check-in) e aulas concluídas.
   */
  eventos(desde: Date): { sql: string; params: unknown[] } {
    const sql = `
      SELECT ac.usuario_id, ac.created_at AS quando, ac.activity_type AS tipo, ac.xp
        FROM activity_completion ac JOIN usuario u ON u.id = ac.usuario_id
       WHERE ${this.alunos} AND ac.created_at >= ? AND ac.created_at <= ?
      UNION ALL
      SELECT ua.usuario_id, ua.completed_at, 'aula', 0
        FROM usuario_aula ua JOIN usuario u ON u.id = ua.usuario_id
       WHERE ${this.alunos} AND ua.completed = 1 AND ua.completed_at >= ? AND ua.completed_at <= ?`;
    return {
      sql,
      params: [...this.p(desde, this.now), ...this.p(desde, this.now)],
    };
  }

  /** Último sinal de cada aluno do escopo (check-in é efeito da missão e não conta). */
  ultimaAtividade(): string {
    return `
      SELECT u.id, MAX(x.quando) AS ultima
        FROM usuario u
        LEFT JOIN (
          SELECT usuario_id, created_at AS quando FROM activity_completion WHERE activity_type <> 'checkin'
          UNION ALL
          SELECT usuario_id, GREATEST(COALESCE(completed_at, last_accessed_at), COALESCE(last_accessed_at, completed_at))
            FROM usuario_aula WHERE completed_at IS NOT NULL OR last_accessed_at IS NOT NULL
        ) x ON x.usuario_id = u.id
       WHERE ${this.alunos}
       GROUP BY u.id`;
  }
}

export async function contarAlunos(e: EscopoPainel) {
  const [row] = await e.linhas(
    `SELECT COUNT(*) AS total FROM usuario u WHERE ${e.alunos}`,
    e.p(),
  );
  return num(row?.total);
}

export function eventosPorDiaETipo(e: EscopoPainel, desde: Date) {
  const ev = e.eventos(desde);
  return e.linhas(
    `SELECT DATE_FORMAT(e.quando, '%Y-%m-%d') AS dia, e.tipo, COUNT(*) AS total, SUM(e.xp) AS xp
       FROM (${ev.sql}) e
      GROUP BY dia, e.tipo`,
    ev.params,
  );
}

/** Alunos distintos por dia e nas duas janelas (`atual` desde `inicio`, `anterior` antes). */
export function alunosAtivos(e: EscopoPainel, desde: Date, inicio: Date) {
  const ev = e.eventos(desde);
  const fonte = `(${ev.sql}) e WHERE e.tipo <> 'checkin'`;
  return e.linhas(
    `SELECT DATE_FORMAT(e.quando, '%Y-%m-%d') AS dia, COUNT(DISTINCT e.usuario_id) AS alunos
       FROM ${fonte} GROUP BY dia
     UNION ALL
     SELECT 'atual', COUNT(DISTINCT CASE WHEN e.quando >= ? THEN e.usuario_id END) FROM ${fonte}
     UNION ALL
     SELECT 'anterior', COUNT(DISTINCT CASE WHEN e.quando < ? THEN e.usuario_id END) FROM ${fonte}`,
    [...ev.params, inicio, ...ev.params, inicio, ...ev.params],
  );
}

export async function engajamento(e: EscopoPainel) {
  const semana = new Date(e.now.getTime() - 7 * DIA_MS);
  const mes = new Date(e.now.getTime() - 30 * DIA_MS);
  const [row = {}] = await e.linhas(
    `SELECT SUM(t.ultima >= ?) AS semana,
            SUM(t.ultima < ? AND t.ultima >= ?) AS mes,
            SUM(t.ultima < ?) AS parados,
            SUM(t.ultima IS NULL) AS nunca
       FROM (${e.ultimaAtividade()}) t`,
    [semana, semana, mes, mes, ...e.p()],
  );
  return {
    semana: num(row.semana),
    mes: num(row.mes),
    parados: num(row.parados),
    nunca: num(row.nunca),
  };
}

/** Alunos que começaram (≥ 1 aula) e concluíram (todas as aulas ativas) cada módulo ativo. */
export async function progressoPorModulo(e: EscopoPainel) {
  const totais = `SELECT modulo_id, COUNT(*) AS total FROM aula WHERE active = 1 GROUP BY modulo_id`;
  const rows = await e.linhas(
    `SELECT m.id, m.title AS titulo, m.learning_path AS trilha, t.total AS aulas,
            COALESCE(pr.iniciaram, 0) AS iniciaram, COALESCE(pr.concluiram, 0) AS concluiram
       FROM modulo m
       JOIN (${totais}) t ON t.modulo_id = m.id
       LEFT JOIN (
         SELECT f.modulo_id, COUNT(*) AS iniciaram, SUM(f.feitas >= tt.total) AS concluiram
           FROM (
             SELECT a.modulo_id, ua.usuario_id, COUNT(DISTINCT a.id) AS feitas
               FROM usuario_aula ua
               JOIN aula a ON a.id = ua.aula_id AND a.active = 1
               JOIN usuario u ON u.id = ua.usuario_id
              WHERE ${e.alunos} AND ua.completed = 1
              GROUP BY a.modulo_id, ua.usuario_id
           ) f
           JOIN (${totais}) tt ON tt.modulo_id = f.modulo_id
          GROUP BY f.modulo_id
       ) pr ON pr.modulo_id = m.id
      WHERE m.active = 1
      ORDER BY (m.learning_path = 'principal') DESC, m.learning_path ASC, m.\`order\` ASC, m.id ASC`,
    e.p(),
  );
  return rows.map((row) => ({
    id: num(row.id),
    titulo: texto(row.titulo),
    trilha: texto(row.trilha),
    aulas: num(row.aulas),
    iniciaram: num(row.iniciaram),
    concluiram: num(row.concluiram),
  }));
}

export async function destaquesPorXp(e: EscopoPainel, inicio: Date) {
  const rows = await e.linhas(
    `SELECT u.id, u.name AS nome, SUM(ac.xp) AS xp
       FROM activity_completion ac JOIN usuario u ON u.id = ac.usuario_id
      WHERE ${e.alunos} AND ac.created_at >= ? AND ac.created_at <= ?
      GROUP BY u.id, u.name
     HAVING xp > 0
      ORDER BY xp DESC, u.id ASC
      LIMIT 5`,
    e.p(inicio, e.now),
  );
  return rows.map((row) => ({
    id: num(row.id),
    nome: texto(row.nome),
    xp: num(row.xp),
  }));
}

export async function partidasPorJogo(e: EscopoPainel, inicio: Date) {
  const rows = await e.linhas(
    `SELECT r.slug, MAX(g.title) AS titulo, COUNT(*) AS partidas, COUNT(DISTINCT r.usuario_id) AS alunos
       FROM arcade_run r
       JOIN usuario u ON u.id = r.usuario_id
       LEFT JOIN arcade_game g ON g.slug = r.slug
      WHERE ${e.alunos} AND r.completed = 1 AND r.submitted_at >= ? AND r.submitted_at <= ?
      GROUP BY r.slug
      ORDER BY partidas DESC, r.slug ASC`,
    e.p(inicio, e.now),
  );
  return rows.map((row) => ({
    slug: texto(row.slug),
    titulo: typeof row.titulo === 'string' ? row.titulo : texto(row.slug),
    partidas: num(row.partidas),
    alunos: num(row.alunos),
  }));
}

export async function convitesVencendo(e: EscopoPainel) {
  const ate = new Date(e.now.getTime() + 7 * DIA_MS);
  const [row] = await e.linhas(
    `SELECT COUNT(*) AS total FROM convite c
      WHERE ${e.plataforma ? '1 = 1' : 'c.empresa_id = ?'}
        AND c.revoked = 0 AND c.uses < c.max_uses
        AND c.expires_at > ? AND c.expires_at <= ?`,
    e.plataforma ? [e.now, ate] : [e.empresaId, e.now, ate],
  );
  return num(row?.total);
}
