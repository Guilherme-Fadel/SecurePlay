import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import type { BuscaHttp } from './jwks';

export const CLIENT_ID = 'cliente-teste.apps.googleusercontent.com';
export const JWKS_URI = 'https://www.googleapis.com/oauth2/v3/certs';
export const TOKEN_URI = 'https://oauth2.googleapis.com/token';

export function parDeChaves(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const jwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid,
    use: 'sig',
    alg: 'RS256',
  };
  return { kid, privateKey, jwk };
}

function b64(valor: unknown) {
  return Buffer.from(JSON.stringify(valor)).toString('base64url');
}

/** ID token RS256 assinado com a chave do teste. */
export function assinarIdToken(
  chave: { kid: string; privateKey: KeyObject },
  claims: Record<string, unknown>,
  cabecalho: Record<string, unknown> = {},
) {
  const head = b64({ alg: 'RS256', typ: 'JWT', kid: chave.kid, ...cabecalho });
  const body = b64(claims);
  const assinatura = sign(
    'RSA-SHA256',
    Buffer.from(`${head}.${body}`),
    chave.privateKey,
  ).toString('base64url');
  return `${head}.${body}.${assinatura}`;
}

export function claimsValidas(
  extra: Record<string, unknown> = {},
  agora = Math.floor(Date.now() / 1000),
) {
  return {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    azp: CLIENT_ID,
    sub: '109876543210',
    email: 'prof@escola.edu.br',
    email_verified: true,
    hd: 'escola.edu.br',
    nonce: 'nonce-esperado',
    iat: agora,
    exp: agora + 3600,
    ...extra,
  };
}

function resposta(status: number, corpo: unknown, cacheControl?: string) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (nome: string) =>
        nome.toLowerCase() === 'cache-control' ? (cacheControl ?? null) : null,
    },
    json: () => Promise.resolve(corpo),
  };
}

/**
 * Google simulado: JWKS e endpoint de token em memória. Nenhuma chamada real.
 * `idToken` é o que o endpoint de token devolve na próxima troca.
 */
export function googleSimulado(chaves: { jwk: object }[]) {
  const estado = {
    jwks: { keys: chaves.map((c) => c.jwk) },
    idToken: undefined as string | undefined,
    statusToken: 200,
    trocas: [] as URLSearchParams[],
    buscasJwks: 0,
  };
  const buscar: jest.MockedFunction<BuscaHttp> = jest.fn((url, init) => {
    if (url === JWKS_URI) {
      estado.buscasJwks += 1;
      return Promise.resolve(
        resposta(200, estado.jwks, 'public, max-age=3600'),
      );
    }
    if (url === TOKEN_URI && init?.method === 'POST') {
      estado.trocas.push(new URLSearchParams(init.body));
      return Promise.resolve(
        resposta(estado.statusToken, {
          access_token: 'descartado',
          refresh_token: 'descartado',
          id_token: estado.idToken,
        }),
      );
    }
    return Promise.reject(new Error(`URL inesperada no teste: ${url}`));
  });
  return { estado, buscar };
}
