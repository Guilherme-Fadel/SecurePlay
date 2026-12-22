import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import type { Usuario } from '../../usuario/usuario.entity';
import type { BuscaHttp } from './jwks';
import type { LojaVinculos, VinculoExistente } from './vinculo-regras';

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

/** Contas, vínculos e domínios em memória, com os índices únicos da migração. */
export class LojaEmMemoria implements LojaVinculos {
  readonly contas = new Map<number, Usuario>();
  readonly vinculos: (VinculoExistente & {
    provedor: string;
    email: string;
    usos: number;
  })[] = [];
  readonly dominios = new Map<number, string[]>();

  vinculoPorSub(provedor: string, sub: string) {
    return Promise.resolve(
      this.vinculos.find((v) => v.provedor === provedor && v.sub === sub) ??
        null,
    );
  }

  vinculoDoUsuario(usuarioId: number, provedor: string) {
    return Promise.resolve(
      this.vinculos.find(
        (v) => v.provedor === provedor && v.usuario_id === usuarioId,
      ) ?? null,
    );
  }

  usuarioPorId(id: number) {
    return Promise.resolve(this.contas.get(id) ?? null);
  }

  usuarioPorEmail(email: string) {
    // Como o banco (collation sem diferença de maiúsculas): compara em minúsculas.
    return Promise.resolve(
      [...this.contas.values()].find(
        (c) => (c.email ?? '').toLowerCase() === email.toLowerCase(),
      ) ?? null,
    );
  }

  dominiosDaEmpresa(empresaId: number) {
    return Promise.resolve(this.dominios.get(empresaId) ?? []);
  }

  criarVinculo(dados: {
    usuarioId: number;
    provedor: string;
    sub: string;
    email: string;
  }) {
    const repetido = this.vinculos.some(
      (v) =>
        v.provedor === dados.provedor &&
        (v.sub === dados.sub || v.usuario_id === dados.usuarioId),
    );
    if (repetido) return Promise.resolve(false);
    this.vinculos.push({
      id: this.vinculos.length + 1,
      usuario_id: dados.usuarioId,
      provedor: dados.provedor,
      sub: dados.sub,
      email: dados.email,
      usos: 0,
    });
    return Promise.resolve(true);
  }

  algumaEscolaComDominio() {
    return Promise.resolve([...this.dominios.values()].some((d) => d.length));
  }

  salvarDominios(empresaId: number, dominios: string[]) {
    this.dominios.set(empresaId, dominios);
    return Promise.resolve();
  }

  removerVinculo(usuarioId: number, provedor: string) {
    const antes = this.vinculos.length;
    const restantes = this.vinculos.filter(
      (v) => !(v.usuario_id === usuarioId && v.provedor === provedor),
    );
    this.vinculos.splice(0, this.vinculos.length, ...restantes);
    return Promise.resolve(restantes.length < antes);
  }

  encerrarSessoes(usuarioId: number) {
    const conta = this.contas.get(usuarioId);
    if (conta) conta.session_version = (conta.session_version ?? 0) + 1;
    return Promise.resolve();
  }

  registrarUso(vinculoId: number) {
    const vinculo = this.vinculos.find((v) => v.id === vinculoId);
    if (vinculo) vinculo.usos += 1;
    return Promise.resolve();
  }
}
