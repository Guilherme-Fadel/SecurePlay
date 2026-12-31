import type { SelectQueryBuilder } from 'typeorm';
import type { UsuarioStats } from '../usuario-stats/usuario-stats.entity';

/**
 * O que o ranking sabe de cada participante. Tipo próprio, e não a entidade, para o
 * compilador acusar quem passar a usar um campo que a consulta não traz.
 */
export interface ParticipanteDoRanking {
  usuario_id: number;
  total_points: number;
  current_streak: number;
  /** `YYYY-MM-DD`. */
  last_checkin_date: string | null;
  usuario: {
    name: string | null;
    nickname: string | null;
    empresa: { nome: string } | null;
  };
}

type LinhaDoRanking = Omit<ParticipanteDoRanking, 'usuario'> & {
  name: string | null;
  nickname: string | null;
  empresa_nome: string | null;
};

/**
 * Lê os participantes direto das linhas do banco. Montar uma entidade por aluno (ficha e
 * escola completas) custava centenas de ms de CPU com alguns milhares de alunos.
 * `query` parte de `usuario_stats s`; `escopo` filtra por `u` (usuário).
 */
export async function lerParticipantes(
  query: SelectQueryBuilder<UsuarioStats>,
  escopo: (q: SelectQueryBuilder<UsuarioStats>) => typeof query,
): Promise<ParticipanteDoRanking[]> {
  const linhas = await escopo(
    query
      .leftJoin('s.usuario', 'u')
      .leftJoin('u.empresa', 'e')
      .select('s.usuario_id', 'usuario_id')
      .addSelect('s.total_points', 'total_points')
      .addSelect('s.current_streak', 'current_streak')
      .addSelect(
        "DATE_FORMAT(s.last_checkin_date, '%Y-%m-%d')",
        'last_checkin_date',
      )
      .addSelect('u.name', 'name')
      .addSelect('u.nickname', 'nickname')
      .addSelect('e.nome', 'empresa_nome'),
  ).getRawMany<LinhaDoRanking>();
  return linhas.map((linha) => ({
    usuario_id: Number(linha.usuario_id),
    total_points: Number(linha.total_points),
    current_streak: Number(linha.current_streak),
    last_checkin_date: linha.last_checkin_date,
    usuario: {
      name: linha.name,
      nickname: linha.nickname,
      empresa:
        linha.empresa_nome === null ? null : { nome: linha.empresa_nome },
    },
  }));
}
