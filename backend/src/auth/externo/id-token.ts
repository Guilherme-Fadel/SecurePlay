import { verify as verificarAssinatura } from 'node:crypto';
import type { JwksCache } from './jwks';

/** Motivo interno da recusa (vai para o log); a pessoa vê só a mensagem genérica. */
export class IdTokenInvalido extends Error {
  constructor(readonly motivo: string) {
    super(`ID token inválido: ${motivo}`);
    this.name = 'IdTokenInvalido';
  }
}

export interface IdentidadeExterna {
  sub: string;
  email: string;
  /** Domínio gerenciado (Google Workspace), quando houver. */
  hd: string | null;
}

export interface OpcoesIdToken {
  jwks: JwksCache;
  jwksUri: string;
  issuers: readonly string[];
  audience: string;
  nonce: string;
  agoraMs?: number;
  /** Tolerância de relógio, em segundos. */
  folgaSegundos?: number;
}

const FOLGA_PADRAO_SEGUNDOS = 60;
/** ID token do Google vale 1 h; mais que isso no `exp` é suspeito. */
const VALIDADE_MAXIMA_SEGUNDOS = 2 * 60 * 60;

function decodificarParte(parte: string): Record<string, unknown> {
  try {
    const valor = JSON.parse(
      Buffer.from(parte, 'base64url').toString('utf8'),
    ) as unknown;
    if (typeof valor !== 'object' || valor === null || Array.isArray(valor))
      throw new Error();
    return valor as Record<string, unknown>;
  } catch {
    throw new IdTokenInvalido('formato');
  }
}

function numero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

/**
 * Valida o ID token do provedor (OpenID Connect Core, 3.1.3.7): assinatura RS256
 * por chave do JWKS (pelo `kid`), `iss`, `aud` (e `azp` com várias audiências),
 * `exp`/`iat`, `nonce` e e-mail verificado. Qualquer falha lança `IdTokenInvalido`.
 */
export async function validarIdToken(
  token: unknown,
  opcoes: OpcoesIdToken,
): Promise<IdentidadeExterna> {
  if (typeof token !== 'string' || token.length > 8192)
    throw new IdTokenInvalido('formato');
  const partes = token.split('.');
  if (partes.length !== 3 || partes.some((parte) => !parte))
    throw new IdTokenInvalido('formato');
  const [cabecalhoB64, corpoB64, assinaturaB64] = partes;
  const cabecalho = decodificarParte(cabecalhoB64);
  if (cabecalho.alg !== 'RS256') throw new IdTokenInvalido('algoritmo');
  if (typeof cabecalho.kid !== 'string' || !cabecalho.kid)
    throw new IdTokenInvalido('kid');

  const chave = await opcoes.jwks.chave(opcoes.jwksUri, cabecalho.kid);
  if (!chave) throw new IdTokenInvalido('chave desconhecida');
  const assinaturaOk = verificarAssinatura(
    'RSA-SHA256',
    Buffer.from(`${cabecalhoB64}.${corpoB64}`),
    chave,
    Buffer.from(assinaturaB64, 'base64url'),
  );
  if (!assinaturaOk) throw new IdTokenInvalido('assinatura');

  const claims = decodificarParte(corpoB64);
  if (typeof claims.iss !== 'string' || !opcoes.issuers.includes(claims.iss))
    throw new IdTokenInvalido('iss');

  const audiencias = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiencias.includes(opcoes.audience)) throw new IdTokenInvalido('aud');
  if (
    (audiencias.length > 1 || claims.azp !== undefined) &&
    claims.azp !== opcoes.audience
  )
    throw new IdTokenInvalido('azp');

  const agora = Math.floor((opcoes.agoraMs ?? Date.now()) / 1000);
  const folga = opcoes.folgaSegundos ?? FOLGA_PADRAO_SEGUNDOS;
  const exp = numero(claims.exp);
  const iat = numero(claims.iat);
  if (exp === null || exp + folga <= agora) throw new IdTokenInvalido('exp');
  if (iat === null || iat - folga > agora) throw new IdTokenInvalido('iat');
  if (exp - iat > VALIDADE_MAXIMA_SEGUNDOS) throw new IdTokenInvalido('exp');

  if (typeof claims.nonce !== 'string' || claims.nonce !== opcoes.nonce)
    throw new IdTokenInvalido('nonce');

  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255)
    throw new IdTokenInvalido('sub');
  if (claims.email_verified !== true && claims.email_verified !== 'true')
    throw new IdTokenInvalido('email não verificado');
  if (
    typeof claims.email !== 'string' ||
    claims.email.length > 254 ||
    !/^[^\s@]+@[^\s@]+$/.test(claims.email)
  )
    throw new IdTokenInvalido('email');

  return {
    sub: claims.sub,
    email: claims.email.trim().toLowerCase(),
    hd:
      typeof claims.hd === 'string' && claims.hd
        ? claims.hd.trim().toLowerCase()
        : null,
  };
}
