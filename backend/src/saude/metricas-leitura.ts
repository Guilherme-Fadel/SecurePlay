import type { RedisService } from '../redis/redis.service';
import { percentil, TOTAL_FAIXAS } from './metricas-histograma';
import {
  CAMPOS_TOTAIS,
  CHAVE_ERROS,
  chaveDaHora,
  chaveDoMinuto,
  MAX_ERROS,
  type ErroRegistrado,
} from './metricas.service';

/** Leitura das métricas do painel de saúde: cada consulta é um único EVAL. */
const MINUTO_MS = 60_000;
const HORA_MS = 60 * MINUTO_MS;

export interface Totais {
  requisicoes: number;
  erros4xx: number;
  erros5xx: number;
  mediaMs: number | null;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  /** Maior duração medida. */
  maxMs: number | null;
  /** Pedidos a endereços inexistentes, fora de todos os outros números. */
  robos: number;
}

/** HMGET de várias chaves em um só EVAL (um comando contado no Redis). */
const SCRIPT_HMGET = `
local r = {}
for i, k in ipairs(KEYS) do r[i] = redis.call('HMGET', k, unpack(ARGV)) end
return r
`;

/** HGETALL de várias chaves em um só EVAL. */
const SCRIPT_HGETALL = `
local r = {}
for i, k in ipairs(KEYS) do r[i] = redis.call('HGETALL', k) end
return r
`;

const numero = (valor: unknown) => {
  const n = Number(valor ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Totais (contagens, média e percentis) a partir dos campos somados. */
export function totaisDe(campos: Record<string, number>): Totais {
  const n = campos.n ?? 0;
  const faixas = Array.from(
    { length: TOTAL_FAIXAS },
    (_, i) => campos[`h${i}`] ?? 0,
  );
  const maxMs = n > 0 ? (campos.max ?? null) : null;
  return {
    requisicoes: n,
    erros4xx: campos['4xx'] ?? 0,
    erros5xx: campos['5xx'] ?? 0,
    mediaMs: n > 0 ? Math.round((campos.ms ?? 0) / n) : null,
    p50: percentil(faixas, 0.5, maxMs),
    p95: percentil(faixas, 0.95, maxMs),
    p99: percentil(faixas, 0.99, maxMs),
    maxMs,
    robos: campos.robos ?? 0,
  };
}

/** Soma o campo; `max` fica com o maior valor. */
function juntar(destino: Record<string, number>, campo: string, valor: number) {
  destino[campo] =
    campo === 'max'
      ? Math.max(destino.max ?? 0, valor)
      : (destino[campo] ?? 0) + valor;
}

export type JanelaSerie = '1h' | '24h';
export type PontoSerie = { inicio: string } & Totais;
export type RotaResumo = { rota: string } & Totais;
export type ErroRecente = ErroRegistrado & { em: string };

export class LeituraMetricas {
  constructor(private readonly redis: RedisService) {}

  /** Totais por minuto (`1h`, 60 pontos) ou por hora (`24h`, 24 pontos). */
  async serie(
    janela: JanelaSerie,
    agora: number = Date.now(),
  ): Promise<PontoSerie[]> {
    const passo = janela === '1h' ? MINUTO_MS : HORA_MS;
    const pontos = janela === '1h' ? 60 : 24;
    const chave = janela === '1h' ? chaveDoMinuto : chaveDaHora;
    const inicioAtual = Math.floor(agora / passo) * passo;
    const instantes = Array.from(
      { length: pontos },
      (_, i) => inicioAtual - (pontos - 1 - i) * passo,
    );
    const linhas = (await this.redis.eval(
      SCRIPT_HMGET,
      instantes.map((t) => chave(t)),
      CAMPOS_TOTAIS,
    )) as unknown[][];
    return instantes.map((t, i) => ({
      inicio: new Date(t).toISOString(),
      ...totaisDe(
        Object.fromEntries(
          CAMPOS_TOTAIS.map((campo, j) => [campo, numero(linhas?.[i]?.[j])]),
        ),
      ),
    }));
  }

  /** Últimas 24 h por rota, a partir dos hashes por hora. */
  async porRota(agora: number = Date.now()): Promise<{
    total: Totais;
    rotas: RotaResumo[];
  }> {
    const horaAtual = Math.floor(agora / HORA_MS) * HORA_MS;
    const chaves = Array.from({ length: 24 }, (_, i) =>
      chaveDaHora(horaAtual - i * HORA_MS),
    );
    const hashes = (await this.redis.eval(
      SCRIPT_HGETALL,
      chaves,
      [],
    )) as unknown[][];
    const total: Record<string, number> = {};
    const porRota = new Map<string, Record<string, number>>();
    for (const plano of hashes ?? []) {
      for (let i = 0; i + 1 < (plano?.length ?? 0); i += 2) {
        const campo = String(plano[i]);
        const valor = numero(plano[i + 1]);
        if (!campo.startsWith('r:')) {
          juntar(total, campo, valor);
          continue;
        }
        const separador = campo.lastIndexOf('|');
        if (separador < 0) continue;
        const rota = campo.slice(2, separador);
        const metrica = campo.slice(separador + 1);
        const atual = porRota.get(rota) ?? {};
        juntar(atual, metrica, valor);
        porRota.set(rota, atual);
      }
    }
    return {
      total: totaisDe(total),
      rotas: [...porRota].map(([rota, campos]) => ({
        rota,
        ...totaisDe(campos),
      })),
    };
  }

  /** Últimos erros 5xx (mais recente primeiro). */
  async errosRecentes(): Promise<ErroRecente[]> {
    const itens = (await this.redis.eval(
      "return redis.call('LRANGE', KEYS[1], 0, tonumber(ARGV[1]) - 1)",
      [CHAVE_ERROS],
      [MAX_ERROS],
    )) as unknown[];
    const lista: ErroRecente[] = [];
    for (const item of itens ?? []) {
      try {
        const e = JSON.parse(String(item)) as Record<string, unknown>;
        if (typeof e.rota !== 'string' || typeof e.em !== 'string') continue;
        lista.push({
          rota: e.rota,
          status: numero(e.status),
          erro: typeof e.erro === 'string' ? e.erro : 'Error',
          requestId: typeof e.requestId === 'string' ? e.requestId : undefined,
          em: e.em,
        });
      } catch {
        // Item corrompido: ignora.
      }
    }
    return lista;
  }
}
