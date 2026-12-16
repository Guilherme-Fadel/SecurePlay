import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { TTL_ENCERRADA_SEGUNDOS } from './ao-vivo-regras';
import {
  abrirPergunta,
  apurarPergunta,
  perguntaVencida,
} from './ao-vivo-apuracao';
import { AoVivoErro, SALA_NAO_ENCONTRADA } from './ao-vivo-erros';
import { AoVivoRegistroService } from './ao-vivo-registro.service';
import { SalaAoVivoStore, type ParticipanteSala } from './ao-vivo.store';
import type { SalaEstado } from './ao-vivo.tipos';
import {
  placarDaSala,
  visaoAluno,
  visaoProfessor,
  type VisaoAluno,
  type VisaoProfessor,
} from './ao-vivo.visoes';

/** Saída para os sockets; o gateway implementa (salas do Socket.IO). */
export interface EmissorAoVivo {
  professor(salaId: string, visao: VisaoProfessor): void;
  aluno(salaId: string, usuarioId: number, visao: VisaoAluno): void;
  removido(salaId: string, usuarioId: number): void;
}

export function segundosRestantes(sala: SalaEstado, agora: number): number {
  return Math.max(1, Math.ceil((sala.expiraEm - agora) / 1000));
}

/**
 * Motor da sala ao vivo: fila de mudanças por sala, relógio do servidor que fecha a
 * pergunta, encerramento e publicação das telas. As mudanças de uma sala passam por
 * uma fila em memória (Render: 1 instância); o que precisa ser atômico entre conexões
 * (resposta única, teto, código) é atômico no store (Redis).
 */
@Injectable()
export class AoVivoMotor implements OnModuleDestroy {
  private readonly logger = new Logger('AoVivoMotor');
  private readonly filas = new Map<string, Promise<unknown>>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private emissor: EmissorAoVivo | null = null;

  constructor(
    readonly store: SalaAoVivoStore,
    private readonly registro: AoVivoRegistroService,
  ) {}

  agora(): number {
    return Date.now();
  }

  definirEmissor(emissor: EmissorAoVivo) {
    this.emissor = emissor;
  }

  private aoEncerrar?: (sala: SalaEstado) => void;

  /** Chamado uma vez quando a sala encerra (ex.: o aviso "sala aberta" deixa de valer). */
  definirAoEncerrar(aoEncerrar: (sala: SalaEstado) => void) {
    this.aoEncerrar = aoEncerrar;
  }

  avisarRemovido(salaId: string, usuarioId: number) {
    this.emissor?.removido(salaId, usuarioId);
  }

  onModuleDestroy() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  /** Fila por sala: uma mudança de cada vez (relógio e store consistentes). */
  exclusivo<T>(salaId: string, trabalho: () => Promise<T>): Promise<T> {
    const anterior = this.filas.get(salaId) ?? Promise.resolve();
    const atual = anterior.then(trabalho, trabalho);
    const cauda = atual.then(
      () => undefined,
      () => undefined,
    );
    this.filas.set(salaId, cauda);
    void cauda.then(() => {
      if (this.filas.get(salaId) === cauda) this.filas.delete(salaId);
    });
    return atual;
  }

  async lerViva(salaId: string): Promise<SalaEstado> {
    const sala = await this.store.ler(salaId);
    if (!sala) throw new AoVivoErro(SALA_NAO_ENCONTRADA);
    return sala;
  }

  async ativos(salaId: string): Promise<ParticipanteSala[]> {
    return (await this.store.participantes(salaId)).filter((p) => !p.removido);
  }

  salvar(sala: SalaEstado) {
    return this.store.salvar(
      sala,
      sala.fase === 'encerrada'
        ? TTL_ENCERRADA_SEGUNDOS
        : segundosRestantes(sala, this.agora()),
    );
  }

  async abrir(sala: SalaEstado, indice: number) {
    abrirPergunta(sala, indice, this.agora());
    await this.salvar(sala);
    this.armar(sala);
  }

  /** Relógio do servidor fecha a pergunta no fim do tempo. */
  armar(sala: SalaEstado) {
    this.desarmar(sala.id);
    if (sala.fase !== 'pergunta' || sala.pausada || sala.fechaEm === null)
      return;
    const timer = setTimeout(
      () => this.aoVencer(sala.id, sala.indice),
      Math.max(0, sala.fechaEm - this.agora()) + 50,
    );
    timer.unref?.();
    this.timers.set(sala.id, timer);
  }

  desarmar(salaId: string) {
    const timer = this.timers.get(salaId);
    if (timer) clearTimeout(timer);
    this.timers.delete(salaId);
  }

  private aoVencer(salaId: string, indice: number) {
    this.timers.delete(salaId);
    this.exclusivo(salaId, async () => {
      const sala = await this.store.ler(salaId);
      if (!sala || sala.fase !== 'pergunta' || sala.indice !== indice) return;
      if (await this.fecharSeVenceu(sala)) await this.publicar(sala);
      else this.armar(sala);
    }).catch((error: unknown) =>
      this.logger.warn(
        `Falha ao fechar pergunta da sala ${salaId}: ${String(error)}`,
      ),
    );
  }

  /** Pergunta com o tempo esgotado fecha antes de qualquer outra mudança. */
  async fecharSeVenceu(sala: SalaEstado): Promise<boolean> {
    if (!perguntaVencida(sala, this.agora())) return false;
    await this.fecharPergunta(sala);
    return true;
  }

  async fecharPergunta(sala: SalaEstado) {
    this.desarmar(sala.id);
    const [respostas, participantes] = await Promise.all([
      this.store.respostas(sala.id, sala.indice),
      this.store.participantes(sala.id),
    ]);
    apurarPergunta(sala, respostas, participantes);
    await this.salvar(sala);
  }

  /** Fecha o que estiver aberto, grava o resultado no MySQL e solta código e turma. */
  async encerrar(salaId: string): Promise<SalaEstado | null> {
    const sala = await this.store.ler(salaId);
    if (!sala) return null;
    if (sala.fase === 'encerrada') return sala;
    if (sala.fase === 'pergunta') await this.fecharPergunta(sala);
    const participantes = await this.store.participantes(salaId);
    if (sala.fechadas.some(Boolean) && sala.registroId === null)
      sala.registroId = await this.registro.gravar(
        sala,
        placarDaSala(sala, participantes),
        this.agora(),
      );
    sala.fase = 'encerrada';
    sala.pausada = false;
    sala.fechaEm = null;
    this.desarmar(salaId);
    // A sala e os participantes ficam legíveis pelo TTL curto, para o placar final.
    await this.salvar(sala);
    await this.publicar(sala, participantes);
    await Promise.all([
      this.store.liberarCodigo(sala.codigo, sala.id),
      this.store.liberarTurma(sala.turmaId, sala.id),
      this.store.encerrarDados(
        sala.id,
        sala.perguntas.length,
        TTL_ENCERRADA_SEGUNDOS,
      ),
    ]);
    this.aoEncerrar?.(sala);
    return sala;
  }

  async visaoDoProfessor(sala: SalaEstado): Promise<VisaoProfessor> {
    const participantes = await this.store.participantes(sala.id);
    const respondidas =
      sala.fase === 'pergunta'
        ? (await this.store.respostas(sala.id, sala.indice)).length
        : 0;
    return visaoProfessor(sala, participantes, respondidas, this.agora());
  }

  async visaoDoAluno(sala: SalaEstado, usuarioId: number): Promise<VisaoAluno> {
    const participantes = await this.store.participantes(sala.id);
    const participante = participantes.find(
      (p) => p.usuarioId === usuarioId && !p.removido,
    );
    if (!participante) throw new AoVivoErro(SALA_NAO_ENCONTRADA);
    const resposta =
      sala.fase === 'pergunta'
        ? (await this.store.respostas(sala.id, sala.indice)).find(
            (r) => r.usuarioId === usuarioId,
          )
        : undefined;
    return visaoAluno(sala, participante, {
      placar: placarDaSala(sala, participantes),
      resposta,
      agora: this.agora(),
    });
  }

  async publicarProfessor(sala: SalaEstado) {
    this.emissor?.professor(sala.id, await this.visaoDoProfessor(sala));
  }

  /** Tela do professor e a de cada aluno (cada um recebe só a sua). */
  async publicar(sala: SalaEstado, lidos?: ParticipanteSala[]): Promise<void> {
    if (!this.emissor) return;
    const participantes = lidos ?? (await this.store.participantes(sala.id));
    const respostas =
      sala.fase === 'pergunta'
        ? await this.store.respostas(sala.id, sala.indice)
        : [];
    const agora = this.agora();
    this.emissor.professor(
      sala.id,
      visaoProfessor(sala, participantes, respostas.length, agora),
    );
    const placar = placarDaSala(sala, participantes);
    for (const participante of participantes) {
      if (participante.removido) continue;
      this.emissor.aluno(
        sala.id,
        participante.usuarioId,
        visaoAluno(sala, participante, {
          placar,
          resposta: respostas.find(
            (r) => r.usuarioId === participante.usuarioId,
          ),
          agora,
        }),
      );
    }
  }
}
