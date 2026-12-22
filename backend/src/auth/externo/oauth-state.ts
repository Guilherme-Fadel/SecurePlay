import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { JwtService } from '@nestjs/jwt';
import type { ProvedorExterno } from './provedores';

/** Cookie httpOnly com `state`, `nonce` e o verificador PKCE da tentativa em curso. */
export const LOGIN_EXTERNO_COOKIE = 'login_externo';
/** Tempo para escolher a conta no Google e voltar. */
export const LOGIN_EXTERNO_TTL_SECONDS = 10 * 60;
const FINALIDADE = 'login-externo';

export interface TentativaExterna {
  provedor: ProvedorExterno;
  state: string;
  nonce: string;
  codeVerifier: string;
}

function aleatorio(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** `code_challenge` S256 do PKCE (RFC 7636). */
export function desafioPkce(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier).digest('base64url');
}

export function novaTentativa(provedor: ProvedorExterno): TentativaExterna {
  return {
    provedor,
    state: aleatorio(),
    nonce: aleatorio(),
    // 43 caracteres base64url: dentro do intervalo 43–128 do RFC 7636.
    codeVerifier: aleatorio(32),
  };
}

/** Chave própria do cookie: HMAC-SHA256 de JWT_SECRET com o rótulo `login-externo`. */
function segredo(): string {
  const base = process.env.JWT_SECRET?.trim();
  if (!base) throw new Error('JWT_SECRET não definido');
  return createHmac('sha256', base).update(FINALIDADE).digest('hex');
}

export function assinarTentativa(
  jwt: JwtService,
  tentativa: TentativaExterna,
): string {
  return jwt.sign(
    {
      purpose: FINALIDADE,
      p: tentativa.provedor,
      s: tentativa.state,
      n: tentativa.nonce,
      v: tentativa.codeVerifier,
    },
    {
      secret: segredo(),
      algorithm: 'HS256',
      expiresIn: LOGIN_EXTERNO_TTL_SECONDS,
    },
  );
}

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Lê o cookie da tentativa e confere o `state` devolvido pelo provedor. Cookie
 * ausente, adulterado, vencido, de outro provedor ou `state` diferente: null.
 */
export function lerTentativa(
  jwt: JwtService,
  cookie: unknown,
  provedor: ProvedorExterno,
  stateRecebido: unknown,
): TentativaExterna | null {
  if (typeof cookie !== 'string' || !cookie) return null;
  if (typeof stateRecebido !== 'string' || !stateRecebido) return null;
  try {
    const dados = jwt.verify<Record<string, unknown>>(cookie, {
      secret: segredo(),
      algorithms: ['HS256'],
    });
    const { p, s, n, v } = dados;
    if (
      dados.purpose !== FINALIDADE ||
      p !== provedor ||
      typeof s !== 'string' ||
      typeof n !== 'string' ||
      typeof v !== 'string' ||
      !iguais(s, stateRecebido)
    )
      return null;
    return { provedor, state: s, nonce: n, codeVerifier: v };
  } catch {
    return null;
  }
}

/** Chave Redis que marca o `state` como usado (uma volta por tentativa). */
export function chaveStateUsado(state: string): string {
  return `login-externo:state:${createHash('sha256').update(state).digest('hex')}`;
}
