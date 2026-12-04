import type { ReactNode } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppSearchInput } from '@/components/ui/forms/AppSearchInput';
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

/** Cartela de busca, lista e paginação comum às três abas. */
export function ConteudoLista<T extends { id: number }>({ rotulo, dados, erro, busca, onBusca, onPagina, onNovo, linha, extra }: Props<T>) {
  return <section className="jogos-lista" aria-label={rotulo}>
    <div className="jogos-barra">
      <AppSearchInput label={`Buscar em ${rotulo}`} value={busca} onChange={(event) => onBusca(event.target.value)} placeholder="Buscar" />
      {extra}
      <AppButton size="sm" onClick={onNovo}>Novo</AppButton>
    </div>
    {erro && <p role="alert">Não foi possível carregar. Tente novamente.</p>}
    {!erro && !dados && <p role="status">Carregando...</p>}
    {dados && dados.items.length === 0 && <p>Nada encontrado.</p>}
    {dados && dados.items.length > 0 && <ul className="jogos-itens">{dados.items.map((item) => <li key={item.id}>{linha(item)}</li>)}</ul>}
    {dados && dados.totalPages > 1 && <nav className="jogos-paginas" aria-label="Páginas">
      <AppButton variant="ghost" size="sm" disabled={dados.page <= 1} onClick={() => onPagina(dados.page - 1)}>Anterior</AppButton>
      <span>{dados.page} de {dados.totalPages} · {dados.total} itens</span>
      <AppButton variant="ghost" size="sm" disabled={dados.page >= dados.totalPages} onClick={() => onPagina(dados.page + 1)}>Próxima</AppButton>
    </nav>}
  </section>;
}
