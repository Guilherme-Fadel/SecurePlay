import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

type Linha = Record<string, unknown>;
const num = (value: unknown): number => Number(value ?? 0) || 0;
const data = (value: unknown): string | null =>
  value instanceof Date ? value.toISOString() : null;
const texto = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

/** Última atividade de cada usuário: conclusões (sem check-in), aulas concluídas e último acesso a uma aula. */
const ULTIMA_ATIVIDADE = `
  SELECT x.usuario_id, MAX(x.quando) AS ultima FROM (
    SELECT usuario_id, created_at AS quando FROM activity_completion
     WHERE activity_type <> 'checkin' AND usuario_id IN (?)
    UNION ALL
    SELECT usuario_id, GREATEST(COALESCE(completed_at, last_accessed_at), COALESCE(last_accessed_at, completed_at))
      FROM usuario_aula
     WHERE usuario_id IN (?) AND (completed_at IS NOT NULL OR last_accessed_at IS NOT NULL)
  ) x GROUP BY x.usuario_id`;

/**
 * Leitura do uso de cada conta para a gestão. Sempre limitada à instituição:
 * o administrador passa a própria empresa (lida da conta) e a plataforma, a
 * empresa da rota.
 */
@Injectable()
export class UsuarioAtividadeService {
  constructor(@Inject('DATA_SOURCE') private readonly dataSource: DataSource) {}

  async empresaDoAdministrador(userId: number): Promise<number> {
    const [row] = await this.dataSource.query<Linha[]>(
      'SELECT empresa_id FROM usuario WHERE id = ?',
      [userId],
    );
    const empresaId = num(row?.empresa_id);
    if (!empresaId) {
      throw new NotFoundException(
        'Empresa não encontrada para este administrador',
      );
    }
    return empresaId;
  }

  /** Mapa id → acessos e última atividade, só para ids da instituição; `null` (só a plataforma usa) lê de todas. */
  async acessosDosUsuarios(empresaId: number | null, ids: number[]) {
    const validos = [
      ...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0)),
    ].slice(0, 100);
    if (!validos.length) return {};
    const usuarios = await this.dataSource.query<Linha[]>(
      'SELECT id, last_login_at, last_seen_at FROM usuario WHERE (? IS NULL OR empresa_id = ?) AND id IN (?)',
      [empresaId, empresaId, validos],
    );
    const daEmpresa = usuarios.map((row) => num(row.id));
    if (!daEmpresa.length) return {};
    const atividades = await this.dataSource.query<Linha[]>(ULTIMA_ATIVIDADE, [
      daEmpresa,
      daEmpresa,
    ]);
    const ultima = new Map(
      atividades.map((row) => [num(row.usuario_id), data(row.ultima)]),
    );
    return Object.fromEntries(
      usuarios.map((row) => [
        num(row.id),
        {
          ultimoLogin: data(row.last_login_at),
          ultimoUso: data(row.last_seen_at),
          ultimaAtividade: ultima.get(num(row.id)) ?? null,
        },
      ]),
    );
  }

  /** Resumo de uso e progresso de uma conta da instituição. */
  async resumoDoUsuario(empresaId: number, usuarioId: number) {
    const [usuario] = await this.dataSource.query<Linha[]>(
      `SELECT u.id, u.role, u.last_login_at, u.last_seen_at, u.email_verified_at,
              u.mfa_enabled_at, s.total_points, s.current_streak, s.last_checkin_date
         FROM usuario u LEFT JOIN usuario_stats s ON s.usuario_id = u.id
        WHERE u.id = ? AND u.empresa_id = ?`,
      [usuarioId, empresaId],
    );
    if (!usuario)
      throw new NotFoundException('Usuário não encontrado nesta empresa');

    const [acessos, [contagens], recentes] = await Promise.all([
      this.acessosDosUsuarios(empresaId, [usuarioId]),
      this.dataSource.query<Linha[]>(
        `SELECT
           (SELECT COUNT(*) FROM usuario_aula WHERE usuario_id = ? AND completed = 1) AS aulas,
           (SELECT COUNT(*) FROM activity_completion WHERE usuario_id = ? AND activity_type = 'challenge') AS missoes,
           (SELECT COUNT(*) FROM activity_completion WHERE usuario_id = ? AND activity_type = 'arcade') AS partidas,
           (SELECT COUNT(*) FROM activity_completion WHERE usuario_id = ? AND activity_type = 'module') AS modulos,
           (SELECT COUNT(*) FROM activity_completion WHERE usuario_id = ? AND activity_type <> 'checkin'
               AND created_at >= NOW() - INTERVAL 30 DAY) AS atividades30`,
        [usuarioId, usuarioId, usuarioId, usuarioId, usuarioId],
      ),
      this.dataSource.query<Linha[]>(
        `SELECT ac.activity_type AS tipo, ac.created_at AS quando, ac.xp,
                COALESCE(a.title, m.title, c.title, g.title) AS titulo
           FROM activity_completion ac
           LEFT JOIN aula a ON ac.activity_type IN ('lesson', 'lesson_quiz') AND a.id = ac.activity_id
           LEFT JOIN modulo m ON ac.activity_type = 'module' AND m.id = ac.activity_id
           LEFT JOIN challenge c ON ac.activity_type = 'challenge' AND c.id = ac.activity_id
           LEFT JOIN arcade_run r ON ac.activity_type = 'arcade' AND r.id = ac.activity_id
           LEFT JOIN arcade_game g ON g.slug = r.slug
          WHERE ac.usuario_id = ? AND ac.activity_type <> 'checkin'
          ORDER BY ac.created_at DESC
          LIMIT 8`,
        [usuarioId],
      ),
    ]);
    const acesso = acessos[usuarioId];
    return {
      ultimoLogin: acesso?.ultimoLogin ?? null,
      ultimoUso: acesso?.ultimoUso ?? null,
      ultimaAtividade: acesso?.ultimaAtividade ?? null,
      emailConfirmadoEm: data(usuario.email_verified_at),
      mfaAtivo: usuario.mfa_enabled_at instanceof Date,
      xpTotal: num(usuario.total_points),
      sequenciaAtual: num(usuario.current_streak),
      aulasConcluidas: num(contagens?.aulas),
      modulosConcluidos: num(contagens?.modulos),
      missoesConcluidas: num(contagens?.missoes),
      partidas: num(contagens?.partidas),
      atividadesUltimos30Dias: num(contagens?.atividades30),
      recentes: recentes.map((row) => ({
        tipo: texto(row.tipo) ?? '',
        titulo: texto(row.titulo),
        quando: data(row.quando),
        xp: num(row.xp),
      })),
    };
  }
}
