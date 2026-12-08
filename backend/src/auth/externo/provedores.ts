/**
 * Provedores de login externo (OpenID Connect). A fase 1 tem só o Google; a
 * Microsoft entra depois com outra entrada aqui, sem mudar fluxo, vínculo nem
 * validação do ID token.
 */
export type ProvedorExterno = 'google';

export interface ConfigProvedorOidc {
  provedor: ProvedorExterno;
  /** Valores aceitos no `iss` do ID token. */
  issuers: readonly string[];
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: readonly string[];
  /** Exige a claim `hd` (conta gerenciada do Google Workspace) igual ao domínio do e-mail. */
  exigeDominioGerenciado: boolean;
}

export const GOOGLE_ISSUERS = [
  'https://accounts.google.com',
  'accounts.google.com',
] as const;

/** Caminho do frontend que recebe a volta do Google (e o resultado no modo direto). */
export const CAMINHO_RETORNO_FRONTEND = '/login/google';

function texto(env: NodeJS.ProcessEnv, chave: string): string {
  return env[chave]?.trim() ?? '';
}

/** URL absoluta https (http só em localhost), sem credenciais nem fragmento. */
export function urlDeRetornoValida(valor: string): string | null {
  try {
    const url = new URL(valor);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
      return null;
    if (url.username || url.password || url.hash) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Endereço do site (PUBLIC_SITE_URL) para onde o callback direto volta. Só a
 * origem conta: caminho, busca e fragmento configurados são descartados.
 */
export function origemDoSite(env: NodeJS.ProcessEnv = process.env) {
  const valor = urlDeRetornoValida(texto(env, 'PUBLIC_SITE_URL'));
  return valor ? new URL(valor).origin : null;
}

/**
 * Google ligado só com GOOGLE_OAUTH_CLIENT_ID e GOOGLE_OAUTH_CLIENT_SECRET. A
 * redirect URI vem de GOOGLE_OAUTH_REDIRECT_URI; sem ela, usa a página
 * `/login/google` do site (PUBLIC_SITE_URL), que funciona com o proxy `/api`
 * do Pages (cookies do próprio site). Configuração inválida = desligado.
 */
export function configGoogle(
  env: NodeJS.ProcessEnv = process.env,
): ConfigProvedorOidc | null {
  const clientId = texto(env, 'GOOGLE_OAUTH_CLIENT_ID');
  const clientSecret = texto(env, 'GOOGLE_OAUTH_CLIENT_SECRET');
  if (!clientId || !clientSecret) return null;
  const configurada = texto(env, 'GOOGLE_OAUTH_REDIRECT_URI');
  const site = origemDoSite(env);
  const redirectUri = configurada
    ? urlDeRetornoValida(configurada)
    : site
      ? `${site}${CAMINHO_RETORNO_FRONTEND}`
      : null;
  if (!redirectUri) return null;
  return {
    provedor: 'google',
    issuers: GOOGLE_ISSUERS,
    authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
    clientId,
    clientSecret,
    redirectUri,
    scopes: ['openid', 'email', 'profile'],
    exigeDominioGerenciado: true,
  };
}
