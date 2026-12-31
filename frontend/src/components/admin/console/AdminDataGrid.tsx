import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';

export interface AdminDataGridColumn<Row> {
  key: string;
  label: string;
  render: (row: Row) => ReactNode;
  className?: string;
  width?: string;
  /**
   * Torna o cabeçalho clicável. 'numero' e 'data' começam do maior para o menor; 'texto' começa de A a Z.
   * Cada clique seguinte na mesma coluna inverte a direção.
   */
  ordenar?: TipoOrdenacao;
  /** Valor usado quando a própria grid ordena as linhas (listas sem paginação no servidor). */
  valorOrdenacao?: (row: Row) => string | number | Date | null | undefined;
}

export type TipoOrdenacao = 'numero' | 'data' | 'texto';
export type DirecaoOrdenacao = 'asc' | 'desc';
export interface OrdenacaoGrid { coluna: string; direcao: DirecaoOrdenacao }

/** Próxima ordenação ao clicar no cabeçalho: inverte a coluna atual ou começa a nova pela direção do tipo. */
export function proximaOrdenacao(atual: OrdenacaoGrid | null | undefined, coluna: string, tipo: TipoOrdenacao): OrdenacaoGrid {
  if (atual?.coluna === coluna) return { coluna, direcao: atual.direcao === 'desc' ? 'asc' : 'desc' };
  return { coluna, direcao: tipo === 'texto' ? 'asc' : 'desc' };
}

const comparador = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

const vazio = (valor: unknown) => valor === null || valor === undefined || valor === '';

function compararValores(a: unknown, b: unknown): number {
  const numA = a instanceof Date ? a.getTime() : a;
  const numB = b instanceof Date ? b.getTime() : b;
  if (typeof numA === 'number' && typeof numB === 'number') return numA - numB;
  return comparador.compare(String(numA), String(numB));
}

/** Ordena no navegador; registros sem valor ficam sempre no fim. */
export function ordenarLinhas<Row>(rows: Row[], columns: AdminDataGridColumn<Row>[], ordenacao: OrdenacaoGrid | null | undefined): Row[] {
  const coluna = ordenacao && columns.find((column) => column.key === ordenacao.coluna);
  if (!ordenacao || !coluna?.valorOrdenacao) return rows;
  const valor = coluna.valorOrdenacao;
  const sinal = ordenacao.direcao === 'asc' ? 1 : -1;
  return rows.map((row, indice) => ({ row, indice, chave: valor(row) })).sort((a, b) => {
    if (vazio(a.chave) || vazio(b.chave)) return vazio(a.chave) === vazio(b.chave) ? a.indice - b.indice : vazio(a.chave) ? 1 : -1;
    return (sinal * compararValores(a.chave, b.chave)) || a.indice - b.indice;
  }).map(({ row }) => row);
}

export interface AdminDataGridProps<Row> {
  columns: AdminDataGridColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string | number;
  toolbar?: ReactNode;
  footer?: ReactNode;
  loading?: boolean;
  error?: ReactNode;
  empty?: ReactNode;
  onRetry?: () => void;
  className?: string;
  selectedKey?: string | number | null;
  onSelectRow?: (row: Row) => void;
  onOpenRow?: (row: Row) => void;
  /** Ordenação feita no servidor: a tela guarda o estado e refaz a busca. Sem ela, a grid ordena as linhas que recebeu. */
  ordenacao?: OrdenacaoGrid | null;
  onOrdenacaoChange?: (ordenacao: OrdenacaoGrid) => void;
}

/**
 * Largura padrão: colunas de ícone, nível e situação ficam do tamanho do conteúdo (o título não é cortado,
 * como "Revogar" em 64px) e o espaço que sobra vai para as colunas de texto.
 */
function larguraPadrao<Row>(column: AdminDataGridColumn<Row>): string {
  if (column.className?.includes('admin-grid-icon-column')) return 'minmax(56px, max-content)';
  if (column.key === 'level') return 'minmax(64px, max-content)';
  if (column.key === 'status') return 'minmax(96px, max-content)';
  return 'minmax(96px, 1fr)';
}

function rotuloDirecao(tipo: TipoOrdenacao, direcao: DirecaoOrdenacao): string {
  if (tipo === 'texto') return direcao === 'asc' ? 'de A a Z' : 'de Z a A';
  if (tipo === 'data') return direcao === 'desc' ? 'mais recentes primeiro' : 'mais antigos primeiro';
  return direcao === 'desc' ? 'do maior para o menor' : 'do menor para o maior';
}

/** Grid opt-in do console; telas mantêm controle de busca, ações e paginação. */
export function AdminDataGrid<Row>({ columns, rows, rowKey, toolbar, footer, loading = false, error, empty = 'Nenhum registro encontrado.', onRetry, className, selectedKey, onSelectRow, onOpenRow, ordenacao: ordenacaoExterna, onOrdenacaoChange }: AdminDataGridProps<Row>) {
  const [ordenacaoLocal, setOrdenacaoLocal] = useState<OrdenacaoGrid | null>(null);
  const noServidor = Boolean(onOrdenacaoChange);
  // Ao ordenar no servidor, as linhas e o rodapé atuais ficam à vista até a nova ordem chegar.
  const [retidas, setRetidas] = useState<{ rows: Row[]; footer: ReactNode } | null>(null);
  useEffect(() => { if (retidas && !loading) setRetidas(null); }, [loading, retidas]);
  const reordenando = loading ? retidas : null;
  // React 18 só repassa `inert` como texto; sem ele, daria para agir numa linha prestes a mudar.
  const inerte = reordenando ? { inert: '' } : {};
  const ordenacao = noServidor ? ordenacaoExterna ?? null : ordenacaoLocal;
  const linhasOrdenadas = useMemo(() => (noServidor ? rows : ordenarLinhas(rows, columns, ordenacaoLocal)), [columns, noServidor, ordenacaoLocal, rows]);
  const linhas = reordenando?.rows ?? linhasOrdenadas;
  const tipoDaColuna = (column: AdminDataGridColumn<Row>) => (noServidor || column.valorOrdenacao ? column.ordenar : undefined);
  const alternar = (column: AdminDataGridColumn<Row>, tipo: TipoOrdenacao) => {
    const proxima = proximaOrdenacao(ordenacao, column.key, tipo);
    if (!onOrdenacaoChange) { setOrdenacaoLocal(proxima); return; }
    if (!loading) setRetidas({ rows, footer });
    onOrdenacaoChange(proxima);
  };
  return (
    <section className={cn('admin-data-grid', reordenando && 'is-reordering', className)} aria-busy={loading}>
      <div className="admin-data-grid-toolbar">{toolbar}</div>
      <div className="admin-data-grid-body">
        {loading && !reordenando ? <LoadingIndicator label="Carregando registros" />
          : error ? <div className="admin-data-grid-state is-error" role="alert"><span>{error}</span>{onRetry && <button type="button" onClick={onRetry}>Tentar novamente</button>}</div>
          : linhas.length === 0 ? <div className="admin-data-grid-state">{empty}</div>
          : <div className="admin-data-grid-table-wrap"><table className="admin-data-grid-table" style={{ gridTemplateColumns: columns.map((column) => column.width ?? larguraPadrao(column)).join(' ') }}>
            <thead><tr>{columns.map((column) => {
              const tipo = tipoDaColuna(column);
              if (!tipo) return <th key={column.key} className={column.className} scope="col">{column.label}</th>;
              const ativa = ordenacao?.coluna === column.key ? ordenacao.direcao : null;
              const proxima = proximaOrdenacao(ordenacao, column.key, tipo).direcao;
              return <th key={column.key} className={cn(column.className, 'is-sortable')} scope="col" aria-sort={ativa === 'asc' ? 'ascending' : ativa === 'desc' ? 'descending' : 'none'}>
                <button type="button" className={cn('admin-data-grid-sort', ativa && `is-${ativa}`)} onClick={() => alternar(column, tipo)} title={`Ordenar por ${column.label.toLowerCase()}: ${rotuloDirecao(tipo, proxima)}`}>
                  <span>{column.label}</span><span className="admin-data-grid-sort-mark" aria-hidden="true" />
                </button>
              </th>;
            })}</tr></thead>
            <tbody {...inerte}>{linhas.map((row) => <tr key={rowKey(row)} className={cn(onSelectRow && 'is-selectable', selectedKey === rowKey(row) && 'is-selected')} tabIndex={onSelectRow ? 0 : undefined} onClick={(event) => { if (!(event.target as HTMLElement).closest('button,a,input,select')) onSelectRow?.(row); }} onDoubleClick={(event) => { if (!(event.target as HTMLElement).closest('button,a,input,select')) onOpenRow?.(row); }} onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter') { event.preventDefault(); onOpenRow?.(row); } else if (event.key === ' ') { event.preventDefault(); onSelectRow?.(row); } }}>{columns.map((column) => <td key={column.key} className={column.className} data-label={column.label}>{column.render(row)}</td>)}</tr>)}</tbody>
          </table></div>}
      </div>
      <footer className="admin-data-grid-footer" {...inerte}>{reordenando ? reordenando.footer : footer}</footer>
    </section>
  );
}
