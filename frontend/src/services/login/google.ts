import axios from 'axios';
import { api } from '@/services/api';
import { asRecord, outcomeFromLoginResponse } from './login';
import { classifyLoginError, LOGIN_ERROR_MESSAGES } from './loginErrors';
import type { LoginOutcome } from './types';

/** Única origem aceita para a ida ao Google (a URL vem do backend, mas é conferida aqui também). */
const GOOGLE_AUTH_ORIGIN = 'https://accounts.google.com';

export const GOOGLE_MESSAGES = {
  refused: 'Não foi possível entrar com o Google. Use a conta Google da escola cadastrada no SecurePlay ou entre com e-mail e senha.',
  cancelled: 'O login com o Google foi cancelado. Você pode tentar de novo ou entrar com e-mail e senha.',
  unavailable: 'O login com o Google está indisponível agora. Entre com e-mail e senha ou tente de novo em instantes.',
  checking: 'Confirmando seu acesso com o Google…',
  mfa: 'Confirme seu acesso com o código do app autenticador.',
  mfaSetup: 'Cadastre o aplicativo autenticador para concluir o acesso.',
  passwordSetup: 'Defina sua senha pelo link enviado ao seu e-mail antes de entrar.',
} as const;

/** Capacidades públicas da tela de login (não dizem quais escolas usam o Google). */
export async function getLoginCapabilities(): Promise<{ loginGoogle: boolean }> {
  try {
    const { data } = await api.get<unknown>('/auth/capacidades');
    return { loginGoogle: asRecord(data).loginGoogle === true };
  } catch {
    return { loginGoogle: false };
  }
}

/** Pede ao backend a URL do Google (o cookie da tentativa fica com o navegador) e vai para lá. */
export async function startGoogleLogin(): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const { data } = await api.post<unknown>('/auth/google/inicio');
    const url = asRecord(data).url;
    if (typeof url !== 'string' || new URL(url).origin !== GOOGLE_AUTH_ORIGIN) {
      return { ok: false, message: GOOGLE_MESSAGES.unavailable };
    }
    window.location.assign(url);
    return { ok: true };
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 429) {
      return { ok: false, message: LOGIN_ERROR_MESSAGES.rate_limited };
    }
    return { ok: false, message: GOOGLE_MESSAGES.unavailable };
  }
}

/** O que voltou do Google na URL de /login/google. Lido uma vez e apagado da barra de endereço. */
export type GoogleReturn =
  | { kind: 'code'; code: string; state: string }
  | { kind: 'result'; result: string }
  | { kind: 'cancelled' }
  | { kind: 'none' };

export function readGoogleReturn(search: string): GoogleReturn {
  const params = new URLSearchParams(search);
  const result = params.get('resultado');
  if (result) return { kind: 'result', result };
  if (params.get('error')) return { kind: 'cancelled' };
  const code = params.get('code');
  const state = params.get('state');
  if (code && state) return { kind: 'code', code, state };
  return { kind: 'none' };
}

/** Volta pelo site (padrão): envia código e state ao backend, que abre a sessão no cookie. */
export async function completeGoogleLogin(code: string, state: string): Promise<LoginOutcome> {
  let data: Record<string, unknown>;
  try {
    const response = await api.post<unknown>('/auth/google/callback', { code, state });
    data = asRecord(response.data);
  } catch (error) {
    const failure = classifyLoginError(error);
    if (failure.reason === 'invalid_credentials' || failure.reason === 'invalid_input') {
      return { status: 'error', reason: 'invalid_credentials', message: GOOGLE_MESSAGES.refused };
    }
    if (failure.reason === 'server') return { status: 'error', reason: 'server', message: GOOGLE_MESSAGES.unavailable };
    return { status: 'error', ...failure };
  }
  return outcomeFromLoginResponse(data, '');
}

/** Volta direta pela API (GOOGLE_OAUTH_REDIRECT_URI na API): o resultado chega só como uma palavra. */
export async function outcomeFromGoogleResult(result: string): Promise<LoginOutcome> {
  switch (result) {
    case 'ok':
      return outcomeFromLoginResponse({}, '');
    case 'mfa':
      return { status: 'mfa', setupRequired: false, message: GOOGLE_MESSAGES.mfa };
    case 'mfa_cadastro':
      return { status: 'mfa', setupRequired: true, message: GOOGLE_MESSAGES.mfaSetup };
    case 'senha':
      return { status: 'password_setup', email: '', message: GOOGLE_MESSAGES.passwordSetup };
    case 'mfa_recuperacao':
      return { status: 'error', reason: 'mfa_recovery', message: LOGIN_ERROR_MESSAGES.mfa_recovery };
    case 'cancelado':
      return { status: 'error', reason: 'invalid_input', message: GOOGLE_MESSAGES.cancelled };
    case 'indisponivel':
      return { status: 'error', reason: 'server', message: GOOGLE_MESSAGES.unavailable };
    default:
      return { status: 'error', reason: 'invalid_credentials', message: GOOGLE_MESSAGES.refused };
  }
}

/** Vínculo da própria conta com o Google ("Minha conta"). */
export interface GoogleLinkStatus {
  disponivel: boolean;
  vinculado: boolean;
  email: string | null;
  criadoEm: string | null;
  ultimoUsoEm: string | null;
}

export async function getOwnGoogleLink(): Promise<GoogleLinkStatus> {
  const { data } = await api.get<GoogleLinkStatus>('/auth/google/vinculo');
  return data;
}

export async function unlinkOwnGoogle(senhaAtual: string): Promise<GoogleLinkStatus> {
  const { data } = await api.post<GoogleLinkStatus>('/auth/google/desvincular', { senhaAtual });
  return data;
}

/** Administração da escola: domínios aceitos e vínculo de uma pessoa da escola. */
export interface SchoolGoogleDomains {
  dominios: string[];
  googleConfigurado: boolean;
}

export async function getSchoolGoogleDomains(): Promise<SchoolGoogleDomains> {
  const { data } = await api.get<SchoolGoogleDomains>('/admin/empresa/login-google');
  return data;
}

export async function saveSchoolGoogleDomains(dominios: string[]): Promise<SchoolGoogleDomains> {
  const { data } = await api.put<SchoolGoogleDomains>('/admin/empresa/login-google', { dominios });
  return data;
}

export async function getUserGoogleLink(usuarioId: number): Promise<GoogleLinkStatus> {
  const { data } = await api.get<GoogleLinkStatus>(`/admin/empresa/usuarios/${usuarioId}/login-google`);
  return data;
}

export async function removeUserGoogleLink(usuarioId: number): Promise<GoogleLinkStatus> {
  const { data } = await api.delete<GoogleLinkStatus>(`/admin/empresa/usuarios/${usuarioId}/login-google`);
  return data;
}

/** Mensagem do backend em português (400/404), ou a genérica. */
export function googleAdminError(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback;
  const message = asRecord(error.response?.data).message;
  if (typeof message === 'string' && message.trim() && (error.response?.status ?? 500) < 500) return message;
  return fallback;
}
