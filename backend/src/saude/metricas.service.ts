import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { FastifyInstance } from 'fastify';
import { RedisService } from '../redis/redis.service';
import { faixaDe, TOTAL_FAIXAS } from './metricas-histograma';
import {
  ignorarNasMetricas,
  normalizarRota,
  ROTA_DESCONHECIDA,
} from './metricas-rota';

/**
 * Métricas próprias do painel de saúde, baratas de propósito (Render Free, uma
 * instância que hiberna; Redis contado por comando):
 *
 * - a requisição só soma contadores em memória (hook `onResponse`, síncrono,
 *   sem tocar no Redis);
 * - a cada `INTERVALO_ENVIO_MS`, se houve tráfego, tudo vai ao Redis em UM
 *   `EVAL` (HINCRBY + EXPIRE + lista de erros);
 * - se o Redis falhar, o lote é descartado em silêncio (perde-se no máximo um
 *   intervalo de métricas; nada se acumula sem limite).
 *
 * Pedido a endereço que não existe (404 sem rota, quase sempre robô) só soma em `robos`:
 * não é uso da plataforma e, por responder rápido, puxaria os tempos para baixo.
 *
 * Chaves (TTL de 48 h): `saude:m2:<minuto>` com os totais do minuto e
 * `saude:h2:<hora>` com os totais e o recorte por rota da hora. Rota é sempre a
 * normalizada (ver `normalizarRota`); nada de URL, id, usuário ou IP.
 */
export const INTERVALO_ENVIO_MS = 30_000;
export const TTL_METRICAS_SEGUNDOS = 48 * 60 * 60;
export const TTL_ERROS_SEGUNDOS = 7 * 24 * 60 * 60;
export const MAX_ERROS = 50;
/** Teto de rotas distintas por lote; o excedente entra em `OUTRAS`. */
export const MAX_ROTAS_POR_LOTE = 300;
export const ROTA_EXCEDENTE = 'OUTRAS (excedente)';

export const CHAVE_ERROS = 'saude:erros';
const MINUTO_MS = 60_000;
const HORA_MS = 60 * MINUTO_MS;

export const chaveDoMinuto = (instante: number) =>
  `saude:m2:${Math.floor(instante / MINUTO_MS)}`;
export const chaveDaHora = (instante: number) =>
  `saude:h2:${Math.floor(instante / HORA_MS)}`;

/** Campos de totais de cada hash: n, 4xx, 5xx, soma e maior ms, robôs e as faixas. */
export const CAMPOS_TOTAIS = [
  'n',
  '4xx',
  '5xx',
  'ms',
  'max',
  'robos',
  ...Array.from({ length: TOTAL_FAIXAS }, (_, i) => `h${i}`),
];

export interface RespostaMedida {
  metodo: string | undefined;
  /** Padrão da rota no Fastify (`/turmas/:id`); undefined quando nada casou (404). */
  padrao: string | undefined;
  status: number;
  duracaoMs: number;
}

export interface ErroRegistrado {
  rota: string;
  status: number;
  erro: string;
  requestId?: string;
}

const SCRIPT_ENVIO = `
local ttl = tonumber(ARGV[1])
local n = tonumber(ARGV[2])
local ttlErros = tonumber(ARGV[3])
local maxErros = tonumber(ARGV[4])
local i = 5
for _ = 1, n do
  local chave, campo, valor = KEYS[tonumber(ARGV[i])], ARGV[i + 1], ARGV[i + 2]
  if campo == 'max' or string.sub(campo, -4) == '|max' then
    if tonumber(valor) > tonumber(redis.call('HGET', chave, campo) or '-1') then
      redis.call('HSET', chave, campo, valor)
    end
  else
    redis.call('HINCRBY', chave, campo, valor)
  end
  i = i + 3
end
for k = 1, #KEYS - 1 do redis.call('EXPIRE', KEYS[k], ttl) end
if i <= #ARGV then
  local lista = KEYS[#KEYS]
  while i <= #ARGV do
    redis.call('LPUSH', lista, ARGV[i])
    i = i + 1
  end
  redis.call('LTRIM', lista, 0, maxErros - 1)
  redis.call('EXPIRE', lista, ttlErros)
end
return n
`;

@Injectable()
export class MetricasService implements OnModuleDestroy {
  private readonly logger = new Logger(MetricasService.name);
  private lote = new Map<string, Map<string, number>>();
  private erros: string[] = [];
  private rotasNoLote = new Set<string>();
  private timer?: NodeJS.Timeout;
  private enviando = false;
  private avisouFalha = false;

  constructor(private readonly redis: RedisService) {}

  /** Liga a coleta no Fastify e o envio periódico; chamado uma vez no main.ts. */
  registrar(instance: Pick<FastifyInstance, 'addHook'>): void {
    instance.addHook('onResponse', (request, reply, done) => {
      try {
        this.registrarResposta({
          metodo: request.method,
          padrao: request.routeOptions?.url,
          status: reply.statusCode,
          duracaoMs: reply.elapsedTime,
        });
      } catch {
        // Métrica nunca derruba resposta.
      }
      done();
    });
    if (!this.timer) {
      this.timer = setInterval(() => void this.enviar(), INTERVALO_ENVIO_MS);
      this.timer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Só memória: soma nos contadores do minuto e da hora em andamento. */
  registrarResposta(
    { metodo, padrao, status, duracaoMs }: RespostaMedida,
    agora: number = Date.now(),
  ): void {
    if (ignorarNasMetricas(metodo, padrao)) return;
    const minuto = this.hash(chaveDoMinuto(agora));
    const hora = this.hash(chaveDaHora(agora));
    let rota = normalizarRota(metodo, padrao);
    if (rota.endsWith(ROTA_DESCONHECIDA)) {
      somar(minuto, 'robos', 1);
      somar(hora, 'robos', 1);
      return;
    }
    if (!this.rotasNoLote.has(rota)) {
      if (this.rotasNoLote.size >= MAX_ROTAS_POR_LOTE) rota = ROTA_EXCEDENTE;
      this.rotasNoLote.add(rota);
    }
    const faixa = `h${faixaDe(duracaoMs)}`;
    const ms = Math.max(0, Math.round(Number(duracaoMs) || 0));
    const classe = status >= 500 ? '5xx' : status >= 400 ? '4xx' : null;
    for (const alvo of [minuto, hora]) {
      somar(alvo, 'n', 1);
      somar(alvo, faixa, 1);
      somar(alvo, 'ms', ms);
      maior(alvo, 'max', ms);
      if (classe) somar(alvo, classe, 1);
    }
    somar(hora, `r:${rota}|n`, 1);
    somar(hora, `r:${rota}|${faixa}`, 1);
    somar(hora, `r:${rota}|ms`, ms);
    maior(hora, `r:${rota}|max`, ms);
    if (classe) somar(hora, `r:${rota}|${classe}`, 1);
  }

  /** Erro 5xx já sanitizado pelo filtro global (nome/código, nunca mensagem). */
  registrarErro(erro: ErroRegistrado, agora: Date = new Date()): void {
    try {
      const registro = {
        rota: erro.rota.slice(0, 200),
        status: erro.status,
        erro: erro.erro.slice(0, 120),
        requestId: erro.requestId?.slice(0, 64),
        em: agora.toISOString(),
      };
      this.erros.push(JSON.stringify(registro));
      if (this.erros.length > MAX_ERROS) this.erros.shift();
    } catch {
      // Idem: registro de erro é acessório.
    }
  }

  /** Um EVAL com o lote acumulado; falha do Redis descarta o lote sem propagar. */
  async enviar(): Promise<void> {
    if (this.enviando || (this.lote.size === 0 && this.erros.length === 0))
      return;
    const lote = this.lote;
    const erros = this.erros;
    this.lote = new Map();
    this.erros = [];
    this.rotasNoLote = new Set();
    this.enviando = true;
    try {
      const chaves = [...lote.keys()];
      const triplas: (string | number)[] = [];
      chaves.forEach((chave, indice) => {
        for (const [campo, valor] of lote.get(chave) ?? [])
          triplas.push(indice + 1, campo, valor);
      });
      await this.redis.eval(
        SCRIPT_ENVIO,
        [...chaves, CHAVE_ERROS],
        [
          TTL_METRICAS_SEGUNDOS,
          triplas.length / 3,
          TTL_ERROS_SEGUNDOS,
          MAX_ERROS,
          ...triplas,
          ...erros,
        ],
      );
      this.avisouFalha = false;
    } catch {
      if (!this.avisouFalha)
        this.logger.warn(
          'Métricas de saúde não enviadas (Redis); lote descartado.',
        );
      this.avisouFalha = true;
    } finally {
      this.enviando = false;
    }
  }

  private hash(chave: string): Map<string, number> {
    let campos = this.lote.get(chave);
    if (!campos) {
      campos = new Map();
      this.lote.set(chave, campos);
    }
    return campos;
  }
}

function somar(campos: Map<string, number>, campo: string, valor: number) {
  campos.set(campo, (campos.get(campo) ?? 0) + valor);
}

function maior(campos: Map<string, number>, campo: string, valor: number) {
  campos.set(campo, Math.max(campos.get(campo) ?? 0, valor));
}
