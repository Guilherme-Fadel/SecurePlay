import type { AxiosInstance } from 'axios';

/**
 * Rede de segurança contra envio repetido: um POST/PUT/PATCH/DELETE idêntico
 * (mesmo método, URL, parâmetros e corpo) disparado enquanto o anterior ainda não
 * respondeu reaproveita a mesma resposta em vez de chegar duas vezes ao servidor.
 * Corpos binários (FormData, Blob) não são comparados e seguem normalmente.
 */
export function instalarDedupeDeEnvios(api: AxiosInstance) {
  const emAndamento = new Map<string, Promise<unknown>>();
  const metodos = ['post', 'put', 'patch'] as const;

  const chave = (metodo: string, url: string, dados: unknown, params: unknown) => {
    if (typeof FormData !== 'undefined' && dados instanceof FormData) return null;
    if (typeof Blob !== 'undefined' && dados instanceof Blob) return null;
    try {
      return `${metodo} ${url} ${JSON.stringify(params ?? null)} ${JSON.stringify(dados ?? null)}`;
    } catch {
      return null;
    }
  };

  const compartilhar = <T,>(id: string | null, executar: () => Promise<T>): Promise<T> => {
    if (!id) return executar();
    const atual = emAndamento.get(id);
    if (atual) return atual as Promise<T>;
    const nova = executar().finally(() => emAndamento.delete(id));
    emAndamento.set(id, nova);
    return nova;
  };

  for (const metodo of metodos) {
    const original = api[metodo].bind(api);
    api[metodo] = ((url: string, dados?: unknown, config?: { params?: unknown }) =>
      compartilhar(chave(metodo, url, dados, config?.params), () => original(url, dados, config))) as typeof api.post;
  }

  const removerOriginal = api.delete.bind(api);
  api.delete = ((url: string, config?: { params?: unknown; data?: unknown }) =>
    compartilhar(chave('delete', url, config?.data, config?.params), () => removerOriginal(url, config))) as typeof api.delete;
}
