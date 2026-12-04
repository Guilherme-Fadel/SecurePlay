import type { ReactNode } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppSearchInput } from '@/components/ui/forms/AppSearchInput';
import { AdminListToolbar } from '@/components/admin/AdminListLayout';
import { AdminDataGrid } from '@/components/admin/console/AdminDataGrid';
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
  linha: (item: T) => ReactNode;
  extra?: ReactNode;
}

/** Busca, lista e paginação comuns às três abas, no mesmo grid das demais telas do console. */
export function ConteudoLista<T extends { id: number }>({ rotulo, dados, erro, busca, onBusca, onPagina, onNovo, linha, extra }: Props<T>) {
  return <AdminDataGrid
    className="jogos-grid"
    columns={[{ key: 'item', label: 'Conteúdo', render: (item: T) => <div className="jogos-linha">{linha(item)}</div> }]}
    rows={dados?.items ?? []}
    rowKey={(item) => item.id}
    loading={!erro && !dados}
    error={erro ? 'Não foi possível carregar. Tente novamente.' : undefined}
    empty={busca ? 'Nada encontrado para a busca.' : 'Nada cadastrado ainda.'}
    toolbar={<AdminListToolbar actions={<AppButton size="sm" onClick={onNovo}>Novo</AppButton>}>
      <AppSearchInput label={`Buscar em ${rotulo}`} value={busca} onChange={(event) => onBusca(event.target.value)} placeholder="Buscar" />
      {extra}
    </AdminListToolbar>}
    footer={dados && !erro ? <AdminGridPagination page={dados.page} total={dados.total} totalPages={dados.totalPages} ariaLabel={`Paginação de ${rotulo}`} onPageChange={onPagina} /> : null}
  />;
}
