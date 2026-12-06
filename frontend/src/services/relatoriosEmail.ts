import { api } from './api';

/** `semanal_professor`: resumo semanal das turmas; `mensal_escola`: relatório mensal da escola. */
export type TipoRelatorioEmail = 'semanal_professor' | 'mensal_escola';

export interface PreferenciaRelatorioEmail {
  tipo: TipoRelatorioEmail;
  ativo: boolean;
}

/** Interruptor da própria conta (o backend decide o tipo pelo papel). */
export async function obterPreferenciaRelatorio(): Promise<PreferenciaRelatorioEmail> {
  return (await api.get<PreferenciaRelatorioEmail>('/relatorios-email/preferencia')).data;
}

export async function definirPreferenciaRelatorio(ativo: boolean): Promise<PreferenciaRelatorioEmail> {
  return (await api.put<PreferenciaRelatorioEmail>('/relatorios-email/preferencia', { ativo })).data;
}

/** Descadastro de um clique, sem login: o token vem do fragmento do link do e-mail. */
export async function descadastrarRelatorio(token: string): Promise<{ tipo: TipoRelatorioEmail }> {
  return (await api.post<{ sucesso: true; tipo: TipoRelatorioEmail }>('/relatorios-email/descadastrar', { token })).data;
}
