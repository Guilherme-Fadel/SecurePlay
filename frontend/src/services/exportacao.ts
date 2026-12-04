import { api } from './api';

/** Baixa um CSV gerado pelo servidor (a sessão vai no cookie) e entrega o arquivo ao navegador. */
export async function baixarCsv(caminho: string, params: Record<string, string | undefined> = {}): Promise<void> {
  const query = new URLSearchParams(Object.entries(params).filter((par): par is [string, string] => Boolean(par[1]))).toString();
  const resposta = await api.get<Blob>(`${caminho}${query ? `?${query}` : ''}`, { responseType: 'blob' });
  const disposicao = String(resposta.headers['content-disposition'] ?? '');
  const nome = /filename="([^"]+)"/.exec(disposicao)?.[1] ?? 'relatorio.csv';
  const url = URL.createObjectURL(resposta.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  // No DOM e com o endereço liberado só depois: alguns navegadores cancelam o download se o blob some no mesmo instante.
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
