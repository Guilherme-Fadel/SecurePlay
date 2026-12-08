import { createHash } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { trocarCodigo, urlDeAutorizacao } from './cliente-oidc';
import { normalizarDominios, dominiosDoBanco } from './dominios';
import { IdTokenInvalido } from './id-token';
import { JwksCache } from './jwks';
import {
  assinarTentativa,
  chaveStateUsado,
  desafioPkce,
  lerTentativa,
  novaTentativa,
} from './oauth-state';
import {
  CLIENT_ID,
  assinarIdToken,
  claimsValidas,
  googleSimulado,
  parDeChaves,
} from './oidc-test-support';
import { configGoogle } from './provedores';

const ENV = {
  GOOGLE_OAUTH_CLIENT_ID: CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET: 'segredo-do-cliente',
  PUBLIC_SITE_URL: 'https://secureplaybr.com',
};

describe('tentativa de login externo (state, nonce e PKCE em cookie assinado)', () => {
  const jwt = new JwtService();
  const ambiente = process.env.JWT_SECRET;
  beforeAll(() => {
    process.env.JWT_SECRET = 'segredo-jwt-de-teste-com-mais-de-32-caracteres';
  });
  afterAll(() => {
    process.env.JWT_SECRET = ambiente;
  });
  afterEach(() => jest.useRealTimers());

  it('gera state, nonce e verificador aleatórios e um verificador PKCE válido', () => {
    const a = novaTentativa('google');
    const b = novaTentativa('google');
    expect(a.state).not.toBe(b.state);
    expect(a.nonce).not.toBe(a.state);
    expect(a.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
  });

  it('desafio PKCE é o SHA-256 em base64url do verificador (S256)', () => {
    const verificador = novaTentativa('google').codeVerifier;
    const esperado = createHash('sha256')
      .update(verificador, 'ascii')
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(desafioPkce(verificador)).toBe(esperado);
    expect(desafioPkce(verificador)).toHaveLength(43);
  });

  it('lê de volta a tentativa com o state certo', () => {
    const tentativa = novaTentativa('google');
    const cookie = assinarTentativa(jwt, tentativa);
    expect(lerTentativa(jwt, cookie, 'google', tentativa.state)).toEqual(
      tentativa,
    );
  });

  it('recusa state diferente, ausente ou cookie ausente', () => {
    const tentativa = novaTentativa('google');
    const cookie = assinarTentativa(jwt, tentativa);
    expect(lerTentativa(jwt, cookie, 'google', 'outro-state')).toBeNull();
    expect(lerTentativa(jwt, cookie, 'google', undefined)).toBeNull();
    expect(lerTentativa(jwt, undefined, 'google', tentativa.state)).toBeNull();
  });

  it('recusa cookie adulterado ou assinado com outra chave', () => {
    const tentativa = novaTentativa('google');
    const [h, , s] = assinarTentativa(jwt, tentativa).split('.');
    const corpo = Buffer.from(
      JSON.stringify({
        purpose: 'login-externo',
        p: 'google',
        s: tentativa.state,
        n: 'nonce-do-atacante',
        v: tentativa.codeVerifier,
      }),
    ).toString('base64url');
    expect(
      lerTentativa(jwt, `${h}.${corpo}.${s}`, 'google', tentativa.state),
    ).toBeNull();
    // Token de sessão (JWT_SECRET puro) não serve como tentativa.
    const comSegredoDaSessao = jwt.sign(
      { purpose: 'login-externo', p: 'google', s: 'x', n: 'y', v: 'z' },
      { secret: process.env.JWT_SECRET },
    );
    expect(lerTentativa(jwt, comSegredoDaSessao, 'google', 'x')).toBeNull();
  });

  it('recusa tentativa vencida (10 min)', () => {
    jest.useFakeTimers({ now: new Date('2026-12-08T12:00:00Z') });
    const tentativa = novaTentativa('google');
    const cookie = assinarTentativa(jwt, tentativa);
    jest.setSystemTime(new Date('2026-12-08T12:10:01Z'));
    expect(lerTentativa(jwt, cookie, 'google', tentativa.state)).toBeNull();
  });

  it('marca de state usado não guarda o state em claro', () => {
    const chave = chaveStateUsado('abc');
    expect(chave).not.toContain('abc');
    expect(chave).toBe(
      `login-externo:state:${createHash('sha256').update('abc').digest('hex')}`,
    );
  });
});

describe('cliente OIDC do Google', () => {
  const config = configGoogle(ENV)!;
  const chave = parDeChaves('k1');

  it('URL de autorização: code, PKCE S256, state, nonce e escopos openid email profile', () => {
    const tentativa = novaTentativa('google');
    const url = new URL(urlDeAutorizacao(config, tentativa));
    expect(url.origin + url.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    const q = url.searchParams;
    expect(q.get('response_type')).toBe('code');
    expect(q.get('client_id')).toBe(CLIENT_ID);
    expect(q.get('redirect_uri')).toBe('https://secureplaybr.com/login/google');
    expect(q.get('scope')).toBe('openid email profile');
    expect(q.get('state')).toBe(tentativa.state);
    expect(q.get('nonce')).toBe(tentativa.nonce);
    expect(q.get('code_challenge')).toBe(desafioPkce(tentativa.codeVerifier));
    expect(q.get('code_challenge_method')).toBe('S256');
    // O verificador e o segredo do cliente nunca vão ao navegador.
    expect(url.toString()).not.toContain(tentativa.codeVerifier);
    expect(url.toString()).not.toContain('segredo-do-cliente');
  });

  it('troca o código com o verificador PKCE e valida o ID token (nonce da tentativa)', async () => {
    const google = googleSimulado([chave]);
    const tentativa = novaTentativa('google');
    google.estado.idToken = assinarIdToken(
      chave,
      claimsValidas({ nonce: tentativa.nonce }),
    );
    const identidade = await trocarCodigo(config, tentativa, 'codigo-1', {
      buscar: google.buscar,
      jwks: new JwksCache(google.buscar),
    });
    expect(identidade.sub).toBe('109876543210');
    const troca = google.estado.trocas[0];
    expect(troca.get('grant_type')).toBe('authorization_code');
    expect(troca.get('code')).toBe('codigo-1');
    expect(troca.get('code_verifier')).toBe(tentativa.codeVerifier);
    expect(troca.get('redirect_uri')).toBe(config.redirectUri);
  });

  it('ID token com o nonce de outra tentativa é recusado', async () => {
    const google = googleSimulado([chave]);
    const tentativa = novaTentativa('google');
    google.estado.idToken = assinarIdToken(chave, claimsValidas());
    await expect(
      trocarCodigo(config, tentativa, 'c', {
        buscar: google.buscar,
        jwks: new JwksCache(google.buscar),
      }),
    ).rejects.toThrow(IdTokenInvalido);
  });

  it('troca recusada pelo Google vira recusa (código inválido ou reutilizado)', async () => {
    const google = googleSimulado([chave]);
    google.estado.statusToken = 400;
    await expect(
      trocarCodigo(config, novaTentativa('google'), 'c', {
        buscar: google.buscar,
        jwks: new JwksCache(google.buscar),
      }),
    ).rejects.toThrow(IdTokenInvalido);
  });
});

describe('configuração do Google', () => {
  it('desligado sem ID ou segredo do cliente', () => {
    expect(configGoogle({})).toBeNull();
    expect(
      configGoogle({ ...ENV, GOOGLE_OAUTH_CLIENT_SECRET: ' ' }),
    ).toBeNull();
    expect(configGoogle({ ...ENV, GOOGLE_OAUTH_CLIENT_ID: '' })).toBeNull();
  });

  it('redirect URI configurada vence; inválida desliga', () => {
    expect(
      configGoogle({
        ...ENV,
        GOOGLE_OAUTH_REDIRECT_URI:
          'https://secureplay-api.onrender.com/auth/google/callback',
      })?.redirectUri,
    ).toBe('https://secureplay-api.onrender.com/auth/google/callback');
    for (const ruim of [
      'http://secureplay.com/cb',
      'javascript:alert(1)',
      'https://user:senha@site.com/cb',
      'nao-e-url',
    ])
      expect(
        configGoogle({ ...ENV, GOOGLE_OAUTH_REDIRECT_URI: ruim }),
      ).toBeNull();
  });

  it('sem redirect URI nem site válido fica desligado', () => {
    expect(configGoogle({ ...ENV, PUBLIC_SITE_URL: 'ftp://site' })).toBeNull();
  });
});

describe('domínios Google da escola', () => {
  it('normaliza (minúsculas, sem @, sem repetição)', () => {
    expect(
      normalizarDominios([' Escola.EDU.br ', '@escola.edu.br', 'rede.org']),
    ).toEqual(['escola.edu.br', 'rede.org']);
    expect(normalizarDominios([])).toEqual([]);
  });

  it('recusa e-mail pessoal, domínio inválido e lista longa', () => {
    expect(() => normalizarDominios(['gmail.com'])).toThrow(/pessoal/);
    expect(() => normalizarDominios(['escola'])).toThrow(/inválido/);
    expect(() => normalizarDominios(['a b.com'])).toThrow(/inválido/);
    expect(() =>
      normalizarDominios(Array.from({ length: 11 }, (_, i) => `e${i}.edu.br`)),
    ).toThrow(/no máximo/);
    expect(() => normalizarDominios('escola.edu.br')).toThrow();
  });

  it('lista do banco ignora lixo', () => {
    expect(dominiosDoBanco(null)).toEqual([]);
    expect(dominiosDoBanco(['Escola.edu.br', 3, 'x'])).toEqual([
      'escola.edu.br',
    ]);
  });
});
