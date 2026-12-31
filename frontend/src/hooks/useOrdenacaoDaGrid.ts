import { useCallback, useEffect, useState } from 'react';
import type { OrdenacaoGrid } from '@/components/admin/console/AdminDataGrid';

const valida = (valor: unknown): OrdenacaoGrid | null => {
  if (!valor || typeof valor !== 'object') return null;
  const { coluna, direcao } = valor as Record<string, unknown>;
  return typeof coluna === 'string' && /^[a-z_]{1,32}$/i.test(coluna) && (direcao === 'asc' || direcao === 'desc') ? { coluna, direcao } : null;
};

function ler(chave: string): OrdenacaoGrid | null {
  try { return valida(JSON.parse(sessionStorage.getItem(chave) ?? 'null')); } catch { return null; }
}

/** Parâmetros que as listas paginadas no servidor aceitam para ordenar pelo cabeçalho da grid. */
export function paramsDeOrdenacao(ordenacao: OrdenacaoGrid | null | undefined): { ordenar?: string; direcao?: 'asc' | 'desc' } {
  return ordenacao ? { ordenar: ordenacao.coluna, direcao: ordenacao.direcao } : {};
}

/** Ordenação escolhida no cabeçalho, guardada na sessão como os demais filtros da lista. */
export function useOrdenacaoDaGrid(chave: string) {
  const [estado, setEstado] = useState(() => ({ chave, ordenacao: ler(chave) }));
  const ordenacao = estado.chave === chave ? estado.ordenacao : ler(chave);
  const setOrdenacao = useCallback((proxima: OrdenacaoGrid | null) => setEstado({ chave, ordenacao: proxima }), [chave]);
  useEffect(() => {
    if (estado.chave !== chave) return;
    try {
      if (estado.ordenacao) sessionStorage.setItem(chave, JSON.stringify(estado.ordenacao));
      else sessionStorage.removeItem(chave);
    } catch { /* Preferência opcional. */ }
  }, [chave, estado]);
  return [ordenacao, setOrdenacao] as const;
}
