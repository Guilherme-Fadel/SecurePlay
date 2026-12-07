import { TENTATIVAS_POR_MINUTO } from './ao-vivo-regras';
import {
  SalaAoVivoStore,
  type ParticipanteSala,
  type RespostaSala,
  type ResultadoEntrada,
} from './ao-vivo.store';
import type { SalaEstado } from './ao-vivo.tipos';

/** Store em memória com a mesma semântica do Redis (só para testes; sem TTL real). */
export class MemoriaSalaAoVivoStore extends SalaAoVivoStore {
  readonly codigos = new Map<string, string>();
  readonly turmas = new Map<number, string>();
  readonly salas = new Map<string, string>();
  readonly participantesPorSala = new Map<string, Map<number, string>>();
  readonly removidos = new Map<string, Set<number>>();
  readonly respostasPorPergunta = new Map<string, Map<number, string>>();
  readonly tentativas = new Map<number, number>();
  readonly ttls = new Map<string, number>();

  reservarCodigo(codigo: string, salaId: string) {
    if (this.codigos.has(codigo)) return Promise.resolve(false);
    this.codigos.set(codigo, salaId);
    return Promise.resolve(true);
  }
  salaDoCodigo(codigo: string) {
    return Promise.resolve(this.codigos.get(codigo) ?? null);
  }
  liberarCodigo(codigo: string, salaId: string) {
    if (this.codigos.get(codigo) === salaId) this.codigos.delete(codigo);
    return Promise.resolve();
  }
  reservarTurma(turmaId: number, salaId: string) {
    const atual = this.turmas.get(turmaId);
    if (atual) return Promise.resolve(atual);
    this.turmas.set(turmaId, salaId);
    return Promise.resolve(null);
  }
  salaDaTurma(turmaId: number) {
    return Promise.resolve(this.turmas.get(turmaId) ?? null);
  }
  liberarTurma(turmaId: number, salaId: string) {
    if (this.turmas.get(turmaId) === salaId) this.turmas.delete(turmaId);
    return Promise.resolve();
  }
  salvar(sala: SalaEstado, ttl: number) {
    this.salas.set(sala.id, JSON.stringify(sala));
    this.ttls.set(sala.id, ttl);
    return Promise.resolve();
  }
  ler(salaId: string) {
    const valor = this.salas.get(salaId);
    return Promise.resolve(valor ? (JSON.parse(valor) as SalaEstado) : null);
  }
  entrar(
    salaId: string,
    participante: Omit<ParticipanteSala, 'entrada' | 'removido'>,
    maximo: number,
  ): Promise<ResultadoEntrada> {
    const mapa =
      this.participantesPorSala.get(salaId) ?? new Map<number, string>();
    this.participantesPorSala.set(salaId, mapa);
    const fora = this.removidos.get(salaId) ?? new Set<number>();
    if (fora.has(participante.usuarioId)) return Promise.resolve('removido');
    if (mapa.has(participante.usuarioId)) return Promise.resolve('ja');
    if (mapa.size - fora.size >= maximo) return Promise.resolve('cheia');
    mapa.set(
      participante.usuarioId,
      `${mapa.size + 1}|${participante.apelido}`,
    );
    return Promise.resolve('novo');
  }
  participantes(salaId: string) {
    const mapa =
      this.participantesPorSala.get(salaId) ?? new Map<number, string>();
    const fora = this.removidos.get(salaId) ?? new Set<number>();
    return Promise.resolve(
      [...mapa.entries()]
        .map(([usuarioId, valor]) => {
          const separador = valor.indexOf('|');
          return {
            usuarioId,
            entrada: Number(valor.slice(0, separador)),
            apelido: valor.slice(separador + 1),
            removido: fora.has(usuarioId),
          };
        })
        .sort((a, b) => a.entrada - b.entrada),
    );
  }
  remover(salaId: string, usuarioId: number) {
    if (!this.participantesPorSala.get(salaId)?.has(usuarioId))
      return Promise.resolve(false);
    const fora = this.removidos.get(salaId) ?? new Set<number>();
    fora.add(usuarioId);
    this.removidos.set(salaId, fora);
    return Promise.resolve(true);
  }
  responder(salaId: string, indice: number, resposta: RespostaSala) {
    const chave = `${salaId}:${indice}`;
    const mapa =
      this.respostasPorPergunta.get(chave) ?? new Map<number, string>();
    this.respostasPorPergunta.set(chave, mapa);
    if (mapa.has(resposta.usuarioId)) return Promise.resolve(false);
    mapa.set(
      resposta.usuarioId,
      `${resposta.alternativa}|${resposta.decorridoMs}`,
    );
    return Promise.resolve(true);
  }
  respostas(salaId: string, indice: number) {
    const mapa =
      this.respostasPorPergunta.get(`${salaId}:${indice}`) ??
      new Map<number, string>();
    return Promise.resolve(
      [...mapa.entries()].map(([usuarioId, valor]) => {
        const [alternativa, decorridoMs] = String(valor).split('|').map(Number);
        return { usuarioId, alternativa, decorridoMs };
      }),
    );
  }
  encerrarDados(salaId: string, perguntas: number) {
    for (let i = 0; i < perguntas; i++)
      this.respostasPorPergunta.delete(`${salaId}:${i}`);
    return Promise.resolve();
  }
  tentativaPermitida(usuarioId: number) {
    const total = (this.tentativas.get(usuarioId) ?? 0) + 1;
    this.tentativas.set(usuarioId, total);
    return Promise.resolve(total <= TENTATIVAS_POR_MINUTO);
  }
}
