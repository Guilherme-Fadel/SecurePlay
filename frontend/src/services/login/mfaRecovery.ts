import axios from 'axios';
import { api } from '@/services/api';
import { classifyLoginError, LOGIN_ERROR_MESSAGES } from './loginErrors';
import type { LoginOutcome } from './types';

/** Token do link de recuperação do MFA: 32 bytes em base64url, sem preenchimento. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const MFA_RECOVERY_LINK_INVALID =
  'Este link de recuperação é inválido, expirou ou já foi usado. Peça um novo à gestão da plataforma.';

const DEFAULT_MESSAGE = 'Cadastre o app autenticador para concluir a recuperação.';

/** Lê o token do `#` do link; devolve null se não tiver o formato esperado. */
export function readMfaRecoveryToken(hash: string): string | null {
  const token = hash.replace(/^#/, '').trim();
  return TOKEN_PATTERN.test(token) ? token : null;
}

/**
 * Abre o recadastro do MFA pelo link do e-mail: identificador e senha da conta + token.
 * Sucesso vira a mesma etapa de MFA do login (cadastro do app); o 410 é o link vencido.
 */
export async function startMfaRecovery(token: string, identifier: string, password: string): Promise<LoginOutcome> {
  const trimmed = identifier.trim();
  if (!trimmed || !password) {
    return { status: 'error', reason: 'missing_fields', message: LOGIN_ERROR_MESSAGES.missing_fields };
  }
  try {
    const response = await api.post<unknown>('/auth/mfa/recovery', { token, identifier: trimmed, password });
    const data = typeof response.data === 'object' && response.data !== null ? (response.data as Record<string, unknown>) : {};
    const message = typeof data.message === 'string' && data.message.trim() ? data.message : DEFAULT_MESSAGE;
    return { status: 'mfa', setupRequired: true, message };
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 410) {
      return { status: 'error', reason: 'mfa_recovery', message: MFA_RECOVERY_LINK_INVALID };
    }
    return { status: 'error', ...classifyLoginError(error) };
  }
}
