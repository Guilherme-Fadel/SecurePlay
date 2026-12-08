import { KeyObject, createPublicKey, type JsonWebKey } from 'node:crypto';

/** Busca HTTP mínima (injetável nos testes; em produção, o `fetch` do Node). */
export type BuscaHttp = (
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

export const buscaPadrao: BuscaHttp = (url, init) =>
  fetch(url, { ...init, redirect: 'error' });

const TTL_PADRAO_MS = 60 * 60 * 1000;
const TTL_MAXIMO_MS = 24 * 60 * 60 * 1000;
/** Chave desconhecida força nova busca, mas no máximo uma vez por minuto. */
const INTERVALO_MINIMO_RECARGA_MS = 60 * 1000;
const TEMPO_LIMITE_MS = 5000;

interface Entrada {
  chaves: Map<string, KeyObject>;
  expiraEm: number;
  buscadoEm: number;
}

function maxAgeMs(cacheControl: string | null): number {
  const segundos = /max-age=(\d+)/i.exec(cacheControl ?? '')?.[1];
  if (!segundos) return TTL_PADRAO_MS;
  return Math.min(TTL_MAXIMO_MS, Math.max(60_000, Number(segundos) * 1000));
}

/**
 * Chaves públicas do provedor (JWKS) em cache, pelo `max-age` da resposta. Um
 * `kid` desconhecido (rotação de chave) dispara uma nova busca, limitada a uma
 * por minuto para um token forjado não virar enxurrada de requisições.
 */
export class JwksCache {
  private readonly cache = new Map<string, Entrada>();
  private readonly emAndamento = new Map<string, Promise<Entrada>>();

  constructor(
    private readonly buscar: BuscaHttp = buscaPadrao,
    private readonly agora: () => number = Date.now,
  ) {}

  async chave(uri: string, kid: string): Promise<KeyObject | null> {
    let entrada = this.cache.get(uri);
    const instante = this.agora();
    if (!entrada || entrada.expiraEm <= instante) {
      entrada = await this.carregar(uri);
    } else if (
      !entrada.chaves.has(kid) &&
      instante - entrada.buscadoEm >= INTERVALO_MINIMO_RECARGA_MS
    ) {
      entrada = await this.carregar(uri);
    }
    return entrada.chaves.get(kid) ?? null;
  }

  private carregar(uri: string): Promise<Entrada> {
    const pendente = this.emAndamento.get(uri);
    if (pendente) return pendente;
    const promessa = this.buscarChaves(uri).finally(() =>
      this.emAndamento.delete(uri),
    );
    this.emAndamento.set(uri, promessa);
    return promessa;
  }

  private async buscarChaves(uri: string): Promise<Entrada> {
    const resposta = await this.buscar(uri, {
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    if (!resposta.ok) throw new Error(`JWKS respondeu ${resposta.status}`);
    const corpo = (await resposta.json()) as { keys?: unknown };
    const chaves = new Map<string, KeyObject>();
    for (const jwk of Array.isArray(corpo.keys) ? corpo.keys : []) {
      const chave = jwk as JsonWebKey & { kid?: unknown; use?: unknown };
      if (typeof chave.kid !== 'string' || chave.kty !== 'RSA') continue;
      if (chave.use !== undefined && chave.use !== 'sig') continue;
      try {
        chaves.set(chave.kid, createPublicKey({ key: chave, format: 'jwk' }));
      } catch {
        // Chave malformada: ignorada.
      }
    }
    const instante = this.agora();
    const entrada = {
      chaves,
      buscadoEm: instante,
      expiraEm: instante + maxAgeMs(resposta.headers.get('cache-control')),
    };
    this.cache.set(uri, entrada);
    return entrada;
  }
}
