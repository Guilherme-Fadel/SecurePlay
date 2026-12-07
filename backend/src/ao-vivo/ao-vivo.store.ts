import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { TENTATIVAS_POR_MINUTO } from './ao-vivo-regras';
import type { SalaEstado } from './ao-vivo.tipos';

export interface ParticipanteSala {
  usuarioId: number;
  apelido: string;
  /** Ordem de chegada (1, 2, 3...), atribuída de forma atômica no Redis. */
  entrada: number;
  removido: boolean;
}

export interface RespostaSala {
  usuarioId: number;
  alternativa: number;
  /** Tempo desde a abertura da pergunta, medido no relógio do servidor. */
  decorridoMs: number;
}

export type ResultadoEntrada = 'novo' | 'ja' | 'removido' | 'cheia';

/**
 * Estado da sala ao vivo. A sala e as respostas vivem fora do MySQL (Redis, TTL de 2 h):
 * só o resultado final é gravado no banco. Cada operação concorrente é atômica no store
 * (uma resposta por aluno por pergunta, teto de participantes, código único).
 */
export abstract class SalaAoVivoStore {
  abstract reservarCodigo(
    codigo: string,
    salaId: string,
    ttl: number,
  ): Promise<boolean>;
  abstract salaDoCodigo(codigo: string): Promise<string | null>;
  abstract liberarCodigo(codigo: string, salaId: string): Promise<void>;
  /** Uma sala aberta por turma: devolve a sala que já ocupa a turma, ou null se reservou. */
  abstract reservarTurma(
    turmaId: number,
    salaId: string,
    ttl: number,
  ): Promise<string | null>;
  abstract salaDaTurma(turmaId: number): Promise<string | null>;
  abstract liberarTurma(turmaId: number, salaId: string): Promise<void>;
  abstract salvar(sala: SalaEstado, ttl: number): Promise<void>;
  abstract ler(salaId: string): Promise<SalaEstado | null>;
  abstract entrar(
    salaId: string,
    participante: Omit<ParticipanteSala, 'entrada' | 'removido'>,
    maximo: number,
    ttl: number,
  ): Promise<ResultadoEntrada>;
  abstract participantes(salaId: string): Promise<ParticipanteSala[]>;
  abstract remover(
    salaId: string,
    usuarioId: number,
    ttl: number,
  ): Promise<boolean>;
  /** Grava só a primeira resposta do aluno para a pergunta (HSETNX). */
  abstract responder(
    salaId: string,
    indice: number,
    resposta: RespostaSala,
    ttl: number,
  ): Promise<boolean>;
  abstract respostas(salaId: string, indice: number): Promise<RespostaSala[]>;
  /** Sala encerrada: apaga as respostas e deixa os participantes só pelo TTL curto. */
  abstract encerrarDados(
    salaId: string,
    perguntas: number,
    ttl: number,
  ): Promise<void>;
  /** Conta uma tentativa de código no minuto corrente; true se ainda está no limite. */
  abstract tentativaPermitida(usuarioId: number): Promise<boolean>;
}

const chave = {
  codigo: (codigo: string) => `aovivo:codigo:${codigo}`,
  turma: (turmaId: number) => `aovivo:turma:${turmaId}`,
  sala: (salaId: string) => `aovivo:sala:${salaId}`,
  participantes: (salaId: string) => `aovivo:sala:${salaId}:participantes`,
  removidos: (salaId: string) => `aovivo:sala:${salaId}:removidos`,
  respostas: (salaId: string, indice: number) =>
    `aovivo:sala:${salaId}:respostas:${indice}`,
  tentativas: (usuarioId: number) => `aovivo:tentativas:${usuarioId}`,
};

const ENTRAR = `
if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 1 then return 'removido' end
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1 then return 'ja' end
local total = redis.call('HLEN', KEYS[1])
if total - redis.call('SCARD', KEYS[2]) >= tonumber(ARGV[3]) then return 'cheia' end
redis.call('HSET', KEYS[1], ARGV[1], (total + 1) .. '|' .. ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[4])
return 'novo'
`;

const REMOVER = `
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 0 then return 0 end
redis.call('SADD', KEYS[2], ARGV[1])
redis.call('EXPIRE', KEYS[2], ARGV[2])
return 1
`;

const RESPONDER = `
local gravou = redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2])
if gravou == 1 then redis.call('EXPIRE', KEYS[1], ARGV[3]) end
return gravou
`;

const RESERVAR_TURMA = `
local atual = redis.call('GET', KEYS[1])
if atual then return atual end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return false
`;

const LIBERAR_SE_DONO =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end; return 0";

const LER_PARTICIPANTES = `
return {redis.call('HGETALL', KEYS[1]), redis.call('SMEMBERS', KEYS[2])}
`;

function lerParticipantes(
  pares: string[],
  removidos: string[],
): ParticipanteSala[] {
  const fora = new Set(removidos.map(Number));
  const lista: ParticipanteSala[] = [];
  for (let i = 0; i + 1 < pares.length; i += 2) {
    const usuarioId = Number(pares[i]);
    const valor = pares[i + 1];
    const separador = valor.indexOf('|');
    lista.push({
      usuarioId,
      entrada: Number(valor.slice(0, separador)),
      apelido: valor.slice(separador + 1),
      removido: fora.has(usuarioId),
    });
  }
  return lista.sort((a, b) => a.entrada - b.entrada);
}

function lerRespostas(pares: string[]): RespostaSala[] {
  const lista: RespostaSala[] = [];
  for (let i = 0; i + 1 < pares.length; i += 2) {
    const [alternativa, decorridoMs] = pares[i + 1].split('|').map(Number);
    lista.push({ usuarioId: Number(pares[i]), alternativa, decorridoMs });
  }
  return lista;
}

@Injectable()
export class RedisSalaAoVivoStore extends SalaAoVivoStore {
  constructor(private readonly redis: RedisService) {
    super();
  }

  async reservarCodigo(codigo: string, salaId: string, ttl: number) {
    return this.redis.acquireLease(chave.codigo(codigo), salaId, ttl * 1000);
  }

  salaDoCodigo(codigo: string) {
    return this.redis.get(chave.codigo(codigo));
  }

  liberarCodigo(codigo: string, salaId: string) {
    return this.redis.releaseLease(chave.codigo(codigo), salaId);
  }

  async reservarTurma(turmaId: number, salaId: string, ttl: number) {
    const atual = (await this.redis.eval(
      RESERVAR_TURMA,
      [chave.turma(turmaId)],
      [salaId, ttl],
    )) as string | null;
    return atual ?? null;
  }

  salaDaTurma(turmaId: number) {
    return this.redis.get(chave.turma(turmaId));
  }

  async liberarTurma(turmaId: number, salaId: string) {
    await this.redis.eval(LIBERAR_SE_DONO, [chave.turma(turmaId)], [salaId]);
  }

  salvar(sala: SalaEstado, ttl: number) {
    return this.redis.set(chave.sala(sala.id), JSON.stringify(sala), ttl);
  }

  async ler(salaId: string) {
    const valor = await this.redis.get(chave.sala(salaId));
    return valor ? (JSON.parse(valor) as SalaEstado) : null;
  }

  async entrar(
    salaId: string,
    participante: Omit<ParticipanteSala, 'entrada' | 'removido'>,
    maximo: number,
    ttl: number,
  ) {
    return (await this.redis.eval(
      ENTRAR,
      [chave.participantes(salaId), chave.removidos(salaId)],
      [participante.usuarioId, participante.apelido, maximo, ttl],
    )) as ResultadoEntrada;
  }

  async participantes(salaId: string) {
    const [pares, removidos] = (await this.redis.eval(
      LER_PARTICIPANTES,
      [chave.participantes(salaId), chave.removidos(salaId)],
      [],
    )) as [string[], string[]];
    return lerParticipantes(pares, removidos);
  }

  async remover(salaId: string, usuarioId: number, ttl: number) {
    return (
      (await this.redis.eval(
        REMOVER,
        [chave.participantes(salaId), chave.removidos(salaId)],
        [usuarioId, ttl],
      )) === 1
    );
  }

  async responder(
    salaId: string,
    indice: number,
    resposta: RespostaSala,
    ttl: number,
  ) {
    return (
      (await this.redis.eval(
        RESPONDER,
        [chave.respostas(salaId, indice)],
        [
          resposta.usuarioId,
          `${resposta.alternativa}|${resposta.decorridoMs}`,
          ttl,
        ],
      )) === 1
    );
  }

  async respostas(salaId: string, indice: number) {
    const pares = (await this.redis.eval(
      "return redis.call('HGETALL', KEYS[1])",
      [chave.respostas(salaId, indice)],
      [],
    )) as string[];
    return lerRespostas(pares);
  }

  async encerrarDados(salaId: string, perguntas: number, ttl: number) {
    const chaves = [
      chave.participantes(salaId),
      chave.removidos(salaId),
      ...Array.from({ length: perguntas }, (_, i) =>
        chave.respostas(salaId, i),
      ),
    ];
    await this.redis.eval(
      "redis.call('EXPIRE', KEYS[1], ARGV[1]); redis.call('EXPIRE', KEYS[2], ARGV[1]); for i = 3, #KEYS do redis.call('DEL', KEYS[i]) end; return 1",
      chaves,
      [ttl],
    );
  }

  async tentativaPermitida(usuarioId: number) {
    const tentativas = await this.redis.incrBy(
      chave.tentativas(usuarioId),
      1,
      60,
    );
    return tentativas <= TENTATIVAS_POR_MINUTO;
  }
}
