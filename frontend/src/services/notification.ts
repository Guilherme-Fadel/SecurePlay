import { api } from "@/services/api";

export const NOTIFICATION_TYPES = ['conquista', 'progresso', 'ranking', 'turma', 'gestao', 'seguranca', 'aviso'] as const;
export type NotificationType = typeof NOTIFICATION_TYPES[number];

export interface Notification{
    id: number;
    usuario_id: number;
    title: string;
    message: string;
    /** Tipo fechado do backend; valores antigos ou desconhecidos chegam como string e caem no ícone padrão. */
    type: NotificationType | (string & {});
    link?: string | null;
    readed: boolean;
    created_at: Date
}

export async function getNotification(usuario_id?: number): Promise<Notification[]>{
    const params = usuario_id ? { id: usuario_id } : {};
    const response = await api.get('/notification/buscar', { params });
    return response.data;
}

export async function markNotificationAsRead(id: number): Promise<void> {
    await api.patch(`/notification/ler/${id}`);
}

export async function markAllNotificationsAsRead(usuario_id: number): Promise<void> {
    await api.patch(`/notification/ler-todas/${usuario_id}`);
}

export function timeAgo(date: Date | string): string {
  const diff = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (diff < 60) return 'Agora mesmo';
  if (diff < 3600) return `Há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `Há ${Math.floor(diff / 3600)} hora${Math.floor(diff / 3600) > 1 ? 's' : ''}`;
  if (diff < 2592000) return `Há ${Math.floor(diff / 86400)} dia${Math.floor(diff / 86400) > 1 ? 's' : ''}`;
  return new Date(date).toLocaleDateString('pt-BR');
}
/** Avisada quando outra parte da tela muda notificações (ex.: janela de novidades da Home): o sino recarrega. */
export const EVENTO_NOTIFICACOES_MUDARAM = 'secureplay:notificacoes-mudaram';

export interface AvisosDaHome {
  salas: string[];
  tarefas: number[];
  desafios: number[];
}

/** Avisos da Home (sala aberta, tarefa nova, desafio novo) com notificação ainda não lida. */
export async function avisosDaHomeNaoLidos(): Promise<AvisosDaHome> {
  return (await api.get('/notification/avisos-da-home')).data;
}

export async function lerAvisosDaHome(avisos: AvisosDaHome): Promise<void> {
  await api.patch('/notification/avisos-da-home/lidos', avisos);
  window.dispatchEvent(new Event(EVENTO_NOTIFICACOES_MUDARAM));
}
