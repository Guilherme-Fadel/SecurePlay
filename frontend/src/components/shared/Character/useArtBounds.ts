import { useEffect, useState } from 'react';
import { alphaBounds, type ArtBounds } from './artBounds';

export type ArtBoundsState =
  | { status: 'loading' }
  | { status: 'ready'; bounds: ArtBounds }
  | { status: 'failed' };

type Settled = Exclude<ArtBoundsState, { status: 'loading' }>;

const LOADING: ArtBoundsState = { status: 'loading' };
const FAILED: Settled = { status: 'failed' };
/** Mesma proporção da prancheta (239 × 270): basta para achar a caixa da arte. */
const SAMPLE_WIDTH = 239;
const SAMPLE_HEIGHT = 270;

/**
 * Resultado de cada arte. Caixa medida e arte ilegível valem para sempre; falha ao baixar (rede ou bucket
 * sem CORS, que o navegador não distingue) vale só por `RETRY_AFTER_MS`, para uma queda passageira não
 * deixar a miniatura no personagem vestindo a peça até recarregar a página.
 */
const settled = new Map<string, { result: Settled; until: number }>();
const pending = new Map<string, Promise<Settled>>();
const RETRY_AFTER_MS = 60_000;

function settledResult(key: string): Settled | null {
  const entry = settled.get(key);
  if (!entry) return null;
  if (entry.until > Date.now()) return entry.result;
  settled.delete(key);
  return null;
}

/** As URLs são assinadas e mudam a cada resposta; o arquivo é o mesmo sem a query. */
function cacheKey(url: string): string {
  const cut = url.search(/[?#]/);
  return cut < 0 ? url : url.slice(0, cut);
}

/** Lê a caixa visível de uma imagem já permitida para leitura (CORS ou mesma origem). */
function boundsOf(src: string, cors: boolean): Promise<Settled> {
  return new Promise((resolve) => {
    const image = new Image();
    if (cors) image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE_WIDTH;
        canvas.height = SAMPLE_HEIGHT;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return resolve(FAILED);
        context.drawImage(image, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
        const { data } = context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
        const bounds = alphaBounds(data, SAMPLE_WIDTH, SAMPLE_HEIGHT);
        resolve(bounds ? { status: 'ready', bounds } : FAILED);
      } catch {
        resolve(FAILED); // canvas "tainted" (SecurityError) ou imagem ilegível
      }
    };
    image.onerror = () => resolve(FAILED);
    image.src = src;
  });
}

type Priority = 'high' | 'low' | 'auto';

/**
 * Falhas seguidas de leitura com CORS. O bucket sem regra de CORS recusa todas, e cada tentativa
 * baixaria a arte duas vezes à toa; depois de algumas, as próximas saem como `failed` (personagem
 * vestindo a peça) por `CORS_PAUSE_MS` e então voltam a tentar. Uma leitura bem-sucedida zera a contagem.
 */
const CORS_GIVE_UP_AFTER = 3;
const CORS_PAUSE_MS = 5 * 60_000;
let corsFailures = 0;
let corsPausedUntil = 0;

type Measured = { result: Settled; transient: boolean };

/** Baixa a arte em modo CORS; `null` se o navegador recusar a resposta (sem CORS ou rede). */
async function fetchForReading(url: string, cache: RequestCache, priority: Priority): Promise<Blob | null> {
  try {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit', cache, priority } as RequestInit);
    return response.ok ? await response.blob() : null;
  } catch {
    return null;
  }
}

/**
 * Mede uma cópia local (mesma origem) da arte. A exibição usa `<img>` comum, sem CORS, então só a
 * medição depende do bucket liberar CORS. Primeiro tenta o cache; se a cópia guardada veio sem CORS
 * (carregada pelo personagem), a leitura falha e a segunda busca ignora o cache e guarda uma cópia com
 * CORS, que serve às duas formas de carregar.
 */
async function measure(url: string, priority: Priority): Promise<Measured> {
  if (Date.now() < corsPausedUntil) return { result: FAILED, transient: true };
  const blob = await fetchForReading(url, 'default', priority) ?? await fetchForReading(url, 'reload', priority);
  if (!blob) {
    corsFailures += 1;
    if (corsFailures >= CORS_GIVE_UP_AFTER) {
      corsFailures = 0;
      corsPausedUntil = Date.now() + CORS_PAUSE_MS;
    }
    return { result: FAILED, transient: true };
  }
  corsFailures = 0;
  const local = URL.createObjectURL(blob);
  try { return { result: await boundsOf(local, false), transient: false }; } finally { URL.revokeObjectURL(local); }
}

/** Mede as artes em segundo plano, poucas por vez, para a loja abrir com as miniaturas prontas. */
export async function preloadArtBounds(urls: ReadonlyArray<string>, concurrency = 3): Promise<void> {
  const queue = Array.from(new Set(urls)).filter((url) => !settledResult(cacheKey(url)));
  let next = 0;
  const worker = async () => {
    while (next < queue.length) await load(queue[next++], 'low');
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
}

function load(url: string, priority: Priority = 'auto'): Promise<Settled> {
  const key = cacheKey(url);
  const done = settledResult(key);
  if (done) return Promise.resolve(done);
  const running = pending.get(key);
  if (running) return running;
  const task = measure(url, priority).then(({ result, transient }) => {
    settled.set(key, { result, until: transient ? Date.now() + RETRY_AFTER_MS : Infinity });
    pending.delete(key);
    return result;
  });
  pending.set(key, task);
  return task;
}

/** Caixa da arte (fração da prancheta) lida do alfa da própria imagem; `failed` se não der para medir. */
export function useArtBounds(artUrl: string | null): ArtBoundsState {
  const [fetched, setFetched] = useState<{ key: string; result: Settled } | null>(null);
  const key = artUrl ? cacheKey(artUrl) : null;

  useEffect(() => {
    if (!artUrl || !key || settledResult(key)) return undefined;
    let active = true;
    void load(artUrl).then((result) => { if (active) setFetched({ key, result }); });
    return () => { active = false; };
  }, [artUrl, key]);

  if (!key) return FAILED;
  return settledResult(key) ?? (fetched?.key === key ? fetched.result : LOADING);
}
