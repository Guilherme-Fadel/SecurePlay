import { api } from './api';

export interface Pagina<T> { items: T[]; page: number; pageSize: number; total: number; totalPages: number }
export interface Pergunta { id: number; challenge_id: number; text: string; options: string[]; correct_index: number; explanation: string | null; order: number }
export interface AmostraPhishing {
  id: number; kind: 'email' | 'site' | 'message'; is_phishing: boolean; signals: string[]; explanation: string;
  difficulty: 'iniciante' | 'intermediario' | 'avancado'; active: boolean;
  content: { sender?: string; subject?: string; url?: string; body: string };
}
export type NivelDado = 'publico' | 'interno' | 'confidencial' | 'secreto';
export interface ItemDados { id: number; label: string; correct_level: NivelDado; explanation: string; active: boolean }
export interface DesafioResumo { id: number; title: string }

const base = '/platform/admin/jogos';
const params = (busca: string, page: number, extra: Record<string, string | number | undefined> = {}) => {
  const query = new URLSearchParams({ page: String(page), pageSize: '20' });
  if (busca.trim()) query.set('q', busca.trim());
  for (const [chave, valor] of Object.entries(extra)) if (valor) query.set(chave, String(valor));
  return query.toString();
};

export const listarDesafios = async () => (await api.get<DesafioResumo[]>(`${base}/desafios`)).data;
type Ordem = { coluna: string; direcao: 'asc' | 'desc' } | null | undefined;
const ordem = (o: Ordem) => (o ? { ordenar: o.coluna, direcao: o.direcao } : {});
export const listarPerguntas = async (busca: string, page: number, desafioId?: number, ordenacao?: Ordem) => (await api.get<Pagina<Pergunta>>(`${base}/perguntas?${params(busca, page, { desafioId, ...ordem(ordenacao) })}`)).data;
export const listarAmostras = async (busca: string, page: number, ordenacao?: Ordem) => (await api.get<Pagina<AmostraPhishing>>(`${base}/phishing?${params(busca, page, ordem(ordenacao))}`)).data;
export const listarItens = async (busca: string, page: number, ordenacao?: Ordem) => (await api.get<Pagina<ItemDados>>(`${base}/dados?${params(busca, page, ordem(ordenacao))}`)).data;

type Corpo = Record<string, unknown>;
export const salvarPergunta = async (corpo: Corpo, id?: number) => (id ? api.put(`${base}/perguntas/${id}`, corpo) : api.post(`${base}/perguntas`, corpo));
export const removerPergunta = async (id: number) => api.delete(`${base}/perguntas/${id}`);
export const salvarAmostra = async (corpo: Corpo, id?: number) => (id ? api.put(`${base}/phishing/${id}`, corpo) : api.post(`${base}/phishing`, corpo));
export const salvarItem = async (corpo: Corpo, id?: number) => (id ? api.put(`${base}/dados/${id}`, corpo) : api.post(`${base}/dados`, corpo));
