import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

export type DirecaoSql = 'ASC' | 'DESC';

/** O que a grid do console manda ao clicar no cabeçalho: `?ordenar=<coluna>&direcao=asc|desc`. */
export interface PedidoDeOrdenacao {
  ordenar?: unknown;
  direcao?: unknown;
}

/**
 * Traduz o pedido da grid para SQL só pela lista branca da tela; coluna desconhecida
 * (ou valor que não seja texto) é ignorada e a lista segue a ordem padrão.
 */
export function ordenacaoDaGrid(
  pedido: PedidoDeOrdenacao | undefined,
  colunas: Record<string, string | readonly string[]>,
): { expressoes: string[]; direcao: DirecaoSql } | null {
  const coluna = pedido?.ordenar;
  if (typeof coluna !== 'string' || !Object.hasOwn(colunas, coluna))
    return null;
  const direcao: DirecaoSql = pedido?.direcao === 'asc' ? 'ASC' : 'DESC';
  const expressao = colunas[coluna];
  return {
    expressoes: typeof expressao === 'string' ? [expressao] : [...expressao],
    direcao,
  };
}

/**
 * Aplica a ordenação pedida (com o desempate na mesma direção, para a paginação ficar estável)
 * e devolve `false` quando não houve pedido válido, para a tela usar a ordem padrão.
 * Registros sem valor ficam no fim nas duas direções, como na grid que ordena no navegador:
 * no DESC o MySQL já põe NULL no fim; só o ASC precisa do `IS NULL` (que impede usar índice).
 * `vaziosNoFim: false` só onde a consulta usa junção com seleção e paginação (o TypeORM
 * aceita apenas `alias.campo` no ORDER BY desse caso).
 */
export function aplicarOrdenacaoDaGrid<T extends ObjectLiteral>(
  query: SelectQueryBuilder<T>,
  pedido: PedidoDeOrdenacao | undefined,
  colunas: Record<string, string | readonly string[]>,
  desempate: string,
  { vaziosNoFim = true }: { vaziosNoFim?: boolean } = {},
): boolean {
  const ordem = ordenacaoDaGrid(pedido, colunas);
  if (!ordem) return false;
  const [principal] = ordem.expressoes;
  const comVazios = vaziosNoFim && ordem.direcao === 'ASC';
  if (comVazios) query.orderBy(`(${principal}) IS NULL`, 'ASC');
  ordem.expressoes.forEach((expressao, indice) =>
    indice === 0 && !comVazios
      ? query.orderBy(expressao, ordem.direcao)
      : query.addOrderBy(expressao, ordem.direcao),
  );
  query.addOrderBy(desempate, ordem.direcao);
  return true;
}

/** Trecho `ORDER BY` para consultas em SQL puro, também só pela lista branca. */
export function orderByDaGrid(
  pedido: PedidoDeOrdenacao | undefined,
  colunas: Record<string, string | readonly string[]>,
  desempate: string,
): string | null {
  const ordem = ordenacaoDaGrid(pedido, colunas);
  if (!ordem) return null;
  return [
    ...(ordem.direcao === 'ASC'
      ? [`(${ordem.expressoes[0]}) IS NULL ASC`]
      : []),
    ...[...ordem.expressoes, desempate].map(
      (expressao) => `${expressao} ${ordem.direcao}`,
    ),
  ].join(', ');
}

/** Último acesso da conta (o mais recente entre uso e login), igual ao que a grid mostra. */
export const ULTIMO_ACESSO_SQL = (alias: string) =>
  `GREATEST(COALESCE(${alias}.last_seen_at, ${alias}.last_login_at), COALESCE(${alias}.last_login_at, ${alias}.last_seen_at))`;

/** Como `aplicarOrdenacaoDaGrid`, mas sem pedido válido aplica a ordem padrão da tela. */
export function ordenarPelaGrid<T extends ObjectLiteral>(
  query: SelectQueryBuilder<T>,
  pedido: PedidoDeOrdenacao | undefined,
  colunas: Record<string, string | readonly string[]>,
  desempate: string,
  padrao: ReadonlyArray<readonly [string, DirecaoSql]>,
): SelectQueryBuilder<T> {
  if (aplicarOrdenacaoDaGrid(query, pedido, colunas, desempate)) return query;
  padrao.forEach(([campo, direcao], indice) =>
    indice === 0
      ? query.orderBy(campo, direcao)
      : query.addOrderBy(campo, direcao),
  );
  return query;
}
