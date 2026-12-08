import type { BuscaHttp, JwksCache } from './jwks';
import {
  IdTokenInvalido,
  validarIdToken,
  type IdentidadeExterna,
} from './id-token';
import { desafioPkce, type TentativaExterna } from './oauth-state';
import type { ConfigProvedorOidc } from './provedores';

const TEMPO_LIMITE_MS = 8000;

/** URL de autorização (code + PKCE S256 + state + nonce). */
export function urlDeAutorizacao(
  config: ConfigProvedorOidc,
  tentativa: TentativaExterna,
): string {
  const url = new URL(config.authorizationEndpoint);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: config.scopes.join(' '),
    state: tentativa.state,
    nonce: tentativa.nonce,
    code_challenge: desafioPkce(tentativa.codeVerifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return url.toString();
}

/**
 * Troca o código pelo ID token (com o verificador PKCE) e valida o token. O
 * access token e o refresh token que o provedor devolve são descartados aqui:
 * nada é guardado.
 */
export async function trocarCodigo(
  config: ConfigProvedorOidc,
  tentativa: TentativaExterna,
  code: string,
  deps: { buscar: BuscaHttp; jwks: JwksCache; agoraMs?: number },
): Promise<IdentidadeExterna> {
  const resposta = await deps.buscar(config.tokenEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: config.redirectUri,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code_verifier: tentativa.codeVerifier,
    }).toString(),
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });
  if (!resposta.ok)
    throw new IdTokenInvalido(`troca do código respondeu ${resposta.status}`);
  const corpo = (await resposta.json()) as { id_token?: unknown };
  return validarIdToken(corpo?.id_token, {
    jwks: deps.jwks,
    jwksUri: config.jwksUri,
    issuers: config.issuers,
    audience: config.clientId,
    nonce: tentativa.nonce,
    agoraMs: deps.agoraMs,
  });
}
