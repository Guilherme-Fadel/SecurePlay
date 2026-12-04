import { useCallback, useEffect, useState } from 'react';
import type { Pagina } from '@/services/jogosAdmin';

export function mensagemDeErro(error: unknown) {
  const mensagem = (error as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
  return Array.isArray(mensagem) ? mensagem[0] : mensagem ?? 'Não foi possível concluir. Tente novamente.';
}

/** Lista paginada com busca; `recarregar` busca de novo (depois de salvar). */
export function useConteudo<T>(carregar: (busca: string, page: number) => Promise<Pagina<T>>) {
  const [busca, setBusca] = useState('');
  const [page, setPage] = useState(1);
  const [dados, setDados] = useState<Pagina<T> | null>(null);
  const [erro, setErro] = useState(false);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let ativo = true;
    setErro(false);
    carregar(busca, page).then((resultado) => { if (ativo) setDados(resultado); }).catch(() => { if (ativo) setErro(true); });
    return () => { ativo = false; };
  }, [busca, page, versao, carregar]);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  return { busca, setBusca: (valor: string) => { setBusca(valor); setPage(1); }, page, setPage, dados, erro, recarregar };
}
