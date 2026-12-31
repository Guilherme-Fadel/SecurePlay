/** Página (a partir de 1) e tamanho (1 a 100, padrão 25) das listas administrativas. */
export function paginaETamanho(filtros: { page?: number; pageSize?: number }) {
  return {
    page: Number.isFinite(filtros.page)
      ? Math.max(1, Math.floor(filtros.page as number))
      : 1,
    pageSize: Number.isFinite(filtros.pageSize)
      ? Math.min(100, Math.max(1, Math.floor(filtros.pageSize as number)))
      : 25,
  };
}
