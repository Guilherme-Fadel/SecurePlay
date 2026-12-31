/** Só para testes: entidades de `usuario_stats` no formato das linhas de `lerParticipantes`. */
export function linhasDoRanking(entidades: unknown) {
  type Entidade = {
    usuario_id: number;
    total_points: number;
    current_streak?: number;
    last_checkin_date?: string | null;
    usuario?: {
      name?: string;
      nickname?: string;
      empresa?: { nome?: string } | null;
    };
  };
  return (entidades as Entidade[]).map((e) => ({
    usuario_id: e.usuario_id,
    total_points: e.total_points,
    current_streak: e.current_streak ?? 0,
    last_checkin_date: e.last_checkin_date ?? null,
    name: e.usuario?.name ?? null,
    nickname: e.usuario?.nickname ?? null,
    empresa_nome: e.usuario?.empresa?.nome ?? null,
  }));
}
