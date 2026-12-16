import { api } from './api';

export async function startTrial(data: { name: string; email: string; birth_date: string; username?: string; turnstile_token?: string }) {
  await api.post('/registration/trial', data);
}

export async function confirmEmail(token: string, username?: string): Promise<string> {
  const response = await api.post('/registration/confirm-email', { token, username });
  return response.data.password_setup_token as string;
}

/**
 * Define a senha inicial. A resposta já traz a sessão (cookie) quando a conta pode entrar
 * direto; `login_required` indica conta com verificação em duas etapas, que entra pelo login.
 */
export async function setPassword(token: string, password: string): Promise<Record<string, unknown>> {
  const response = await api.post<unknown>('/registration/set-password', { token, password });
  return typeof response.data === 'object' && response.data !== null ? (response.data as Record<string, unknown>) : {};
}

export async function resendEmail(email: string, turnstileToken?: string): Promise<string> {
  const response = await api.post('/registration/resend', { email, turnstile_token: turnstileToken });
  return response.data.mensagem as string;
}

export async function requestPasswordReset(email: string, turnstileToken?: string): Promise<string> {
  const response = await api.post('/registration/forgot-password', { email, turnstile_token: turnstileToken });
  return response.data.mensagem as string;
}

export async function resetStudentPassword(token: string, password: string): Promise<{ sucesso: boolean; mensagem: string; email?: string | null; username?: string | null; login_code: string | null }> {
  const response = await api.post('/registration/student-password-reset', { token, password });
  return response.data;
}
