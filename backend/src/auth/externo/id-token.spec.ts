import { IdTokenInvalido, validarIdToken } from './id-token';
import { JwksCache } from './jwks';
import {
  CLIENT_ID,
  JWKS_URI,
  assinarIdToken,
  claimsValidas,
  googleSimulado,
  parDeChaves,
} from './oidc-test-support';
import { GOOGLE_ISSUERS } from './provedores';

const chave = parDeChaves('chave-1');
const intrusa = parDeChaves('chave-1');

function validar(
  token: string,
  jwks: JwksCache,
  extra: { nonce?: string } = {},
) {
  return validarIdToken(token, {
    jwks,
    jwksUri: JWKS_URI,
    issuers: GOOGLE_ISSUERS,
    audience: CLIENT_ID,
    nonce: extra.nonce ?? 'nonce-esperado',
  });
}

async function motivo(promessa: Promise<unknown>) {
  try {
    await promessa;
  } catch (erro) {
    expect(erro).toBeInstanceOf(IdTokenInvalido);
    return (erro as IdTokenInvalido).motivo;
  }
  throw new Error('deveria recusar');
}

describe('validarIdToken', () => {
  let jwks: JwksCache;
  let google: ReturnType<typeof googleSimulado>;

  beforeEach(() => {
    google = googleSimulado([chave]);
    jwks = new JwksCache(google.buscar);
  });

  it('aceita token válido e devolve sub, e-mail normalizado e hd', async () => {
    const token = assinarIdToken(
      chave,
      claimsValidas({ email: 'Prof@Escola.edu.br' }),
    );
    await expect(validar(token, jwks)).resolves.toEqual({
      sub: '109876543210',
      email: 'prof@escola.edu.br',
      hd: 'escola.edu.br',
    });
  });

  it('aceita o iss sem https (accounts.google.com)', async () => {
    const token = assinarIdToken(
      chave,
      claimsValidas({ iss: 'accounts.google.com' }),
    );
    await expect(validar(token, jwks)).resolves.toMatchObject({
      sub: '109876543210',
    });
  });

  it('recusa assinatura de outra chave com o mesmo kid', async () => {
    const token = assinarIdToken(intrusa, claimsValidas());
    expect(await motivo(validar(token, jwks))).toBe('assinatura');
  });

  it('recusa corpo adulterado depois de assinado', async () => {
    const [h, , s] = assinarIdToken(chave, claimsValidas()).split('.');
    const corpo = Buffer.from(
      JSON.stringify(claimsValidas({ sub: 'outra-pessoa' })),
    ).toString('base64url');
    expect(await motivo(validar(`${h}.${corpo}.${s}`, jwks))).toBe(
      'assinatura',
    );
  });

  it('recusa alg diferente de RS256 (none, HS256)', async () => {
    const semAssinatura = assinarIdToken(chave, claimsValidas(), {
      alg: 'none',
    });
    expect(await motivo(validar(semAssinatura, jwks))).toBe('algoritmo');
    const hs = assinarIdToken(chave, claimsValidas(), { alg: 'HS256' });
    expect(await motivo(validar(hs, jwks))).toBe('algoritmo');
  });

  it('recusa kid desconhecido', async () => {
    const token = assinarIdToken(parDeChaves('outra'), claimsValidas());
    expect(await motivo(validar(token, jwks))).toBe('chave desconhecida');
  });

  it('recusa aud de outro cliente', async () => {
    const token = assinarIdToken(
      chave,
      claimsValidas({
        aud: 'outro.apps.googleusercontent.com',
        azp: undefined,
      }),
    );
    expect(await motivo(validar(token, jwks))).toBe('aud');
  });

  it('recusa várias audiências com azp de outro cliente', async () => {
    const token = assinarIdToken(
      chave,
      claimsValidas({ aud: [CLIENT_ID, 'outro'], azp: 'outro' }),
    );
    expect(await motivo(validar(token, jwks))).toBe('azp');
  });

  it('recusa iss de outro emissor', async () => {
    const token = assinarIdToken(
      chave,
      claimsValidas({ iss: 'https://login.microsoftonline.com/x/v2.0' }),
    );
    expect(await motivo(validar(token, jwks))).toBe('iss');
  });

  it('recusa token expirado (além da folga de 60 s)', async () => {
    const antes = Math.floor(Date.now() / 1000) - 7200;
    const token = assinarIdToken(chave, claimsValidas({}, antes));
    expect(await motivo(validar(token, jwks))).toBe('exp');
  });

  it('recusa token emitido no futuro', async () => {
    const depois = Math.floor(Date.now() / 1000) + 600;
    const token = assinarIdToken(chave, claimsValidas({}, depois));
    expect(await motivo(validar(token, jwks))).toBe('iat');
  });

  it('recusa nonce diferente do da tentativa', async () => {
    const token = assinarIdToken(chave, claimsValidas());
    expect(await motivo(validar(token, jwks, { nonce: 'outro-nonce' }))).toBe(
      'nonce',
    );
  });

  it('recusa token sem nonce', async () => {
    const token = assinarIdToken(chave, claimsValidas({ nonce: undefined }));
    expect(await motivo(validar(token, jwks))).toBe('nonce');
  });

  it('recusa e-mail não verificado', async () => {
    const token = assinarIdToken(
      chave,
      claimsValidas({ email_verified: false }),
    );
    expect(await motivo(validar(token, jwks))).toBe('email não verificado');
  });

  it('recusa token malformado', async () => {
    expect(await motivo(validar('a.b', jwks))).toBe('formato');
    expect(await motivo(validar('###.###.###', jwks))).toBe('formato');
    expect(await motivo(validarIdToken(undefined, {} as never))).toBe(
      'formato',
    );
  });
});

describe('JwksCache', () => {
  it('guarda as chaves em cache e só busca de novo para kid novo, uma vez por minuto', async () => {
    let agora = 1_000_000;
    const google = googleSimulado([chave]);
    const jwks = new JwksCache(google.buscar, () => agora);
    expect(await jwks.chave(JWKS_URI, 'chave-1')).not.toBeNull();
    expect(await jwks.chave(JWKS_URI, 'chave-1')).not.toBeNull();
    expect(google.estado.buscasJwks).toBe(1);

    // kid desconhecido logo em seguida: não busca de novo (limite de 1/min).
    expect(await jwks.chave(JWKS_URI, 'rotacionada')).toBeNull();
    expect(google.estado.buscasJwks).toBe(1);

    // Depois de um minuto, a rotação de chave é buscada.
    const nova = parDeChaves('rotacionada');
    google.estado.jwks = { keys: [chave.jwk, nova.jwk] };
    agora += 61_000;
    expect(await jwks.chave(JWKS_URI, 'rotacionada')).not.toBeNull();
    expect(google.estado.buscasJwks).toBe(2);
  });

  it('expira pelo max-age e busca de novo', async () => {
    let agora = 0;
    const google = googleSimulado([chave]);
    const jwks = new JwksCache(google.buscar, () => agora);
    await jwks.chave(JWKS_URI, 'chave-1');
    agora += 3600 * 1000 + 1;
    await jwks.chave(JWKS_URI, 'chave-1');
    expect(google.estado.buscasJwks).toBe(2);
  });
});
