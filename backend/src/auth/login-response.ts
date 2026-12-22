import type { FastifyReply } from 'fastify';
import type { UsuarioService } from '../usuario/usuario.service';
import type { AuthService } from './auth.service';
import { MFA_CHALLENGE_COOKIE } from './mfa/mfa-challenge';

type ResultadoLogin = Awaited<ReturnType<AuthService['completeSignIn']>>;

/**
 * Resposta HTTP do login (senha ou escola): etapas pendentes sem cookie, desafio
 * de MFA no cookie próprio e curto, ou o cookie de sessão com os dados da conta.
 */
export async function responderLogin(
  result: ResultadoLogin,
  res: FastifyReply,
  authService: AuthService,
  usuarioService: Pick<UsuarioService, 'getUsuarioDados'>,
) {
  res.header('Cache-Control', 'private, no-store');
  if (
    result.requiresEmailVerification ||
    result.requiresPasswordSetup ||
    result.requiresMfaRecovery
  ) {
    return result;
  }

  if (result.requiresMfa) {
    // Desafio de MFA: cookie próprio e curto, nunca o cookie de sessão.
    res.setCookie(
      MFA_CHALLENGE_COOKIE,
      result.challengeToken,
      authService.challengeCookieOptions(result.challengeTtlSeconds),
    );
    return {
      requiresMfa: true,
      mfaSetupRequired: result.mfaSetupRequired,
      message: result.message,
    };
  }

  if (!result.token || !result.userId) throw new Error('Sessão não emitida');
  res.setCookie('token', result.token, authService.cookieOptions);

  const user = await usuarioService.getUsuarioDados(result.userId);

  return {
    message: result.message,
    nome: result.nome,
    user,
  };
}
