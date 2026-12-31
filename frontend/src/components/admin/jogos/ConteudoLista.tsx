import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppSearchInput } from '@/components/ui/forms/AppSearchInput';
import { AdminListToolbar } from '@/components/admin/AdminListLayout';
import { AdminDataGrid, type AdminDataGridColumn, type OrdenacaoGrid } from '@/components/admin/console/AdminDataGrid';
import { AdminGridPagination } from '@/components/admin/console/AdminGridPagination';
import type { Pagina } from '@/services/jogosAdmin';

interface Props<T> {
  rotulo: string;
  dados: Pagina<T> | null;
  erro: boolean;
  busca: string;
  onBusca: (valor: string) => void;
  onPagina: (page: number) => void;
  onNovo: () => void;
  /** Linha principal (negrito) e linha de apoio da coluna Conteúdo. */
  titulo: (item: T) => string;
  detalhe: (item: T) => ReactNode;
  onEditar: (item: T) => void;
  /** Coluna Situação, para conteúdos que podem ser desativados. */
  ativo?: (item: T) => boolean;
  /** Ação de remover, só onde o conteúdo pode ser apagado. */
  onRemover?: (item: T) => void;
  extra?: ReactNode;
  /** Ordenação pelo cabeçalho, feita no servidor. */
  ordenacao?: OrdenacaoGrid | null;
  onOrdenacao?: (ordenacao: OrdenacaoGrid) => void;
}

/** Busca, lista e paginação comuns às três abas, com as mesmas colunas das demais telas do console (Editar, conteúdo, situação). */
export function ConteudoLista<T extends { id: number }>({ rotulo, dados, erro, busca, onBusca, onPagina, onNovo, titulo, detalhe, onEditar, ativo, onRemover, extra, ordenacao, onOrdenacao }: Props<T>) {
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const columns: AdminDataGridColumn<T>[] = [
    { key: 'edit', label: 'Editar', className: 'admin-grid-icon-column', render: (item) => <button type="button" className="admin-grid-icon-action" aria-label={`Editar ${titulo(item)}`} title="Editar" onClick={() => onEditar(item)}><Pencil size={16} aria-hidden="true" /></button> },
    { key: 'item', label: 'Conteúdo', ordenar: 'texto', render: (item) => <><strong>{titulo(item)}</strong><small>{detalhe(item)}</small></> },
  ];
  if (ativo) columns.push({ key: 'status', label: 'Situação', ordenar: 'texto', render: (item) => <span className={`admin-user-status ${ativo(item) ? 'is-active' : 'is-inactive'}`}>{ativo(item) ? 'Ativo' : 'Desativado'}</span> });
  if (onRemover) columns.push({ key: 'remove', label: 'Remover', className: 'admin-grid-icon-column', render: (item) => <button type="button" className="admin-grid-icon-action" aria-label={`Remover ${titulo(item)}`} title="Remover" onClick={() => onRemover(item)}><Trash2 size={16} aria-hidden="true" /></button> });
  return <AdminDataGrid
    className="jogos-grid"
    columns={columns}
    rows={dados?.items ?? []}
    rowKey={(item) => item.id}
    selectedKey={selecionado}
    onSelectRow={(item) => setSelecionado(item.id)}
    onOpenRow={onEditar}
    ordenacao={ordenacao}
    onOrdenacaoChange={onOrdenacao}
    loading={!erro && !dados}
    error={erro ? 'Não foi possível carregar. Tente novamente.' : undefined}
    empty={busca ? 'Nada encontrado para a busca.' : 'Nada cadastrado ainda.'}
    toolbar={<AdminListToolbar actions={<AppButton onClick={onNovo} icon={<Plus size={16} aria-hidden="true" />}>Novo</AppButton>}>
      <AppSearchInput label={`Buscar em ${rotulo}`} value={busca} onChange={(event) => onBusca(event.target.value)} placeholder="Buscar" />
      {extra}
    </AdminListToolbar>}
    footer={dados && !erro ? <AdminGridPagination page={dados.page} total={dados.total} totalPages={dados.totalPages} ariaLabel={`Paginação de ${rotulo}`} onPageChange={onPagina} /> : null}
  />;
}
