import { isAxiosError } from 'axios';
import { api } from './api';

/** Com `responseType: 'blob'` o erro chega como Blob: lê o JSON para a tela mostrar a mensagem do servidor. */
async function erroLegivel(error: unknown): Promise<unknown> {
  if (!isAxiosError(error) || !error.response || !(error.response.data instanceof Blob)) return error;
  try {
    error.response.data = JSON.parse(await error.response.data.text()) as unknown;
  } catch {
    error.response.data = undefined;
  }
  return error;
}

/** Baixa um CSV gerado pelo servidor (a sessão vai no cookie) e entrega o arquivo ao navegador. */
export async function baixarCsv(caminho: string, params: Record<string, string | undefined> = {}): Promise<void> {
  const query = new URLSearchParams(Object.entries(params).filter((par): par is [string, string] => Boolean(par[1]))).toString();
  const resposta = await api.get<Blob>(`${caminho}${query ? `?${query}` : ''}`, { responseType: 'blob' }).catch(async (error: unknown) => {
    throw await erroLegivel(error);
  });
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
