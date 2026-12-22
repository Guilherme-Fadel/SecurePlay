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

/** Formato das exportações: CSV (planilha) ou PDF (tabela pronta para imprimir), gerados no servidor. */
export type FormatoExportacao = 'csv' | 'pdf';

/** Baixa um CSV ou PDF gerado pelo servidor (a sessão vai no cookie) e entrega o arquivo ao navegador. */
export async function baixarArquivo(caminho: string, params: Record<string, string | undefined> = {}): Promise<void> {
  const query = new URLSearchParams(Object.entries(params).filter((par): par is [string, string] => Boolean(par[1]))).toString();
  const resposta = await api.get<Blob>(`${caminho}${query ? `?${query}` : ''}`, { responseType: 'blob' }).catch(async (error: unknown) => {
    throw await erroLegivel(error);
  });
  const disposicao = String(resposta.headers['content-disposition'] ?? '');
  const nome = /filename="([^"]+)"/.exec(disposicao)?.[1] ?? (params.formato === 'pdf' ? 'relatorio.pdf' : 'relatorio.csv');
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

/** Mesmo download; nome mantido para as rotas que só têm CSV (modelo de importação, relatório da escola). */
export const baixarCsv = baixarArquivo;
