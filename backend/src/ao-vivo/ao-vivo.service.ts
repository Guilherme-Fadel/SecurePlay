import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { Turma } from '../turma/entities/turma.entity';
import { TurmaAcessoService } from '../turma/turma-acesso.service';
import { AoVivoAvisosService } from './ao-vivo-avisos.service';
import {
  MAX_PARTICIPANTES,
  MAX_PERGUNTAS,
  TEMPOS_PERMITIDOS,
  TEMPO_PADRAO,
  TTL_SALA_SEGUNDOS,
  gerarCodigo,
  tempoValido,
} from './ao-vivo-regras';
import {
  aulasComQuiz,
  carregarPerguntas,
  temasDoBanco,
  type AulaComQuiz,
  type TemaDoBanco,
} from './ao-vivo-perguntas';
import { pausarSala, retomarSala } from './ao-vivo-apuracao';
import {
  AoVivoErro,
  SALA_ABERTA_NA_TURMA,
  SALA_DO_PROFESSOR_NAO_ENCONTRADA,
} from './ao-vivo-erros';
import { AoVivoMotor, segundosRestantes } from './ao-vivo-motor';
import type { FonteTipo, SalaEstado } from './ao-vivo.tipos';
import type { VisaoProfessor } from './ao-vivo.visoes';

export type ComandoProfessor =
  | 'iniciar'
  | 'fechar'
  | 'placar'
  | 'proxima'
  | 'encerrar';

export interface NovaSala {
  fonte: FonteTipo;
  fonte_id: number;
  tempo?: number;
  quantidade?: number;
}

export interface SalaAbertaResumo {
  id: string;
  codigo: string;
  fase: SalaEstado['fase'];
  fonte_titulo: string;
  participantes: number;
}

type Passo = (sala: SalaEstado) => Promise<void>;

/**
 * Lado do professor no modo ao vivo (J5): criar a sala, apresentar, comandar o jogo,
 * remover participante e encerrar. Escopo: professor vinculado, admin da escola e
 * plataforma (TurmaAcessoService), sempre decidido no servidor.
 */
@Injectable()
export class AoVivoService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly motor: AoVivoMotor,
    @Optional() private readonly avisos?: AoVivoAvisosService,
  ) {}

  private get store() {
    return this.motor.store;
  }

  /** O que dá para jogar com a turma: quizzes das aulas da jornada e temas do banco. */
  async opcoes(atorId: number, turmaId: number) {
    const turma = await this.turmaVisivel(atorId, turmaId);
    const manager = this.dataSource.manager;
    const [aulas, temas]: [AulaComQuiz[], TemaDoBanco[]] = await Promise.all([
      aulasComQuiz(manager, turma.id),
      temasDoBanco(manager, turma.empresa_id),
    ]);
    return {
      aulas,
      temas,
      tempos: [...TEMPOS_PERMITIDOS] as number[],
      tempo_padrao: TEMPO_PADRAO,
      max_perguntas: MAX_PERGUNTAS,
      max_participantes: MAX_PARTICIPANTES,
    };
  }

  async criar(
    atorId: number,
    turmaId: number,
    dto: NovaSala,
  ): Promise<{ id: string; codigo: string }> {
    const turma = await this.turmaAutorizada(atorId, turmaId);
    if (!turma.ativa) throw new ConflictException('Turma arquivada');
    const tempo = dto.tempo ?? TEMPO_PADRAO;
    if (!tempoValido(tempo))
      throw new ConflictException('Tempo por pergunta inválido');
    const { titulo, perguntas } = await carregarPerguntas(
      this.dataSource.manager,
      turma,
      { fonte: dto.fonte, fonteId: dto.fonte_id, quantidade: dto.quantidade },
    );
    const id = randomUUID();
    await this.reservarTurma(turma.id, id);
    let codigo: string | null = null;
    try {
      codigo = await this.reservarCodigo(id);
      const agora = this.motor.agora();
      await this.store.salvar(
        {
          id,
          codigo,
          turmaId: turma.id,
          empresaId: turma.empresa_id,
          criadoPor: atorId,
          fonte: { tipo: dto.fonte, id: dto.fonte_id, titulo },
          tempoSegundos: tempo,
          perguntas,
          fase: 'lobby',
          indice: -1,
          abertaEm: null,
          fechaEm: null,
          // Começa pausada: só anda com a tela do professor aberta.
          pausada: true,
          restanteMs: null,
          fechadas: [],
          placar: {},
          criadaEm: agora,
          iniciadaEm: null,
          expiraEm: agora + TTL_SALA_SEGUNDOS * 1000,
          registroId: null,
        },
        TTL_SALA_SEGUNDOS,
      );
      void this.avisos?.salaAberta(turma, id, titulo);
      return { id, codigo };
    } catch (error) {
      if (codigo) await this.store.liberarCodigo(codigo, id);
      await this.store.liberarTurma(turma.id, id);
      throw error;
    }
  }

  /** Sala aberta da turma (para retomar no console). */
  async salaAberta(
    atorId: number,
    turmaId: number,
  ): Promise<SalaAbertaResumo | null> {
    await this.turmaVisivel(atorId, turmaId);
    const salaId = await this.store.salaDaTurma(turmaId);
    const sala = salaId ? await this.store.ler(salaId) : null;
    if (!sala || sala.fase === 'encerrada' || sala.turmaId !== turmaId)
      return null;
    return {
      id: sala.id,
      codigo: sala.codigo,
      fase: sala.fase,
      fonte_titulo: sala.fonte.titulo,
      participantes: (await this.motor.ativos(sala.id)).length,
    };
  }

  /** Encerrar pelo console (sem a tela de apresentação aberta). */
  async encerrarPelaTurma(
    atorId: number,
    turmaId: number,
    salaId: string,
  ): Promise<{ registro_id: number | null }> {
    await this.turmaAutorizada(atorId, turmaId);
    const sala = await this.store.ler(salaId);
    if (!sala || sala.turmaId !== turmaId)
      throw new NotFoundException(SALA_DO_PROFESSOR_NAO_ENCONTRADA);
    const final = await this.motor.exclusivo(salaId, () =>
      this.motor.encerrar(salaId),
    );
    return { registro_id: final?.registroId ?? null };
  }

  /** Abre a tela de apresentação; se a sala estava pausada, retoma. */
  async apresentar(atorId: number, salaId: string): Promise<VisaoProfessor> {
    await this.autorizarProfessor(atorId, salaId);
    return this.motor.exclusivo(salaId, async () => {
      const sala = await this.motor.lerViva(salaId);
      if (sala.pausada && sala.fase !== 'encerrada') {
        retomarSala(sala, this.motor.agora());
        await this.motor.salvar(sala);
      }
      if (sala.fase === 'pergunta') this.motor.armar(sala);
      await this.motor.publicar(sala);
      return this.motor.visaoDoProfessor(sala);
    });
  }

  async comandar(
    atorId: number,
    salaId: string,
    comando: ComandoProfessor,
  ): Promise<VisaoProfessor> {
    await this.autorizarProfessor(atorId, salaId);
    return this.motor.exclusivo(salaId, async () => {
      if (comando === 'encerrar') {
        const final = await this.motor.encerrar(salaId);
        if (!final) throw new AoVivoErro(SALA_DO_PROFESSOR_NAO_ENCONTRADA);
        return this.motor.visaoDoProfessor(final);
      }
      const sala = await this.motor.lerViva(salaId);
      if (sala.fase === 'encerrada')
        throw new AoVivoErro('A sala já foi encerrada');
      if (sala.pausada) throw new AoVivoErro('Retome a sala para continuar');
      await this.passos[comando](sala);
      await this.motor.publicar(sala);
      return this.motor.visaoDoProfessor(sala);
    });
  }

  private readonly passos: Record<
    Exclude<ComandoProfessor, 'encerrar'>,
    Passo
  > = {
    iniciar: async (sala) => {
      if (sala.fase !== 'lobby') throw new AoVivoErro('A sala já começou');
      if (!(await this.motor.ativos(sala.id)).length)
        throw new AoVivoErro('Espere pelo menos um aluno entrar');
      sala.iniciadaEm = this.motor.agora();
      await this.motor.abrir(sala, 0);
    },
    fechar: async (sala) => {
      if (sala.fase !== 'pergunta')
        throw new AoVivoErro('Nenhuma pergunta aberta');
      await this.motor.fecharPergunta(sala);
    },
    placar: async (sala) => {
      if (sala.fase !== 'resultado')
        throw new AoVivoErro('Feche a pergunta antes do placar');
      sala.fase = 'placar';
      await this.motor.salvar(sala);
    },
    proxima: async (sala) => {
      if (sala.fase !== 'resultado' && sala.fase !== 'placar')
        throw new AoVivoErro('Feche a pergunta antes da próxima');
      if (sala.indice + 1 >= sala.perguntas.length)
        throw new AoVivoErro('Era a última pergunta. Encerre a sala.');
      await this.motor.abrir(sala, sala.indice + 1);
    },
  };

  async remover(
    atorId: number,
    salaId: string,
    usuarioId: number,
  ): Promise<VisaoProfessor> {
    await this.autorizarProfessor(atorId, salaId);
    return this.motor.exclusivo(salaId, async () => {
      const sala = await this.motor.lerViva(salaId);
      if (sala.fase === 'encerrada')
        throw new AoVivoErro('A sala já foi encerrada');
      const ttl = segundosRestantes(sala, this.motor.agora());
      if (!(await this.store.remover(salaId, usuarioId, ttl)))
        throw new AoVivoErro('Participante não encontrado');
      delete sala.placar[String(usuarioId)];
      await this.motor.salvar(sala);
      this.motor.avisarRemovido(salaId, usuarioId);
      await this.motor.publicar(sala);
      return this.motor.visaoDoProfessor(sala);
    });
  }

  /** Professor desconectou (nenhuma tela aberta): a sala congela até ele voltar. */
  async pausar(salaId: string): Promise<void> {
    await this.motor.exclusivo(salaId, async () => {
      const sala = await this.store.ler(salaId);
      if (!sala || sala.fase === 'encerrada' || sala.pausada) return;
      await this.motor.fecharSeVenceu(sala);
      pausarSala(sala, this.motor.agora());
      this.motor.desarmar(salaId);
      await this.motor.salvar(sala);
      await this.motor.publicar(sala);
    });
  }

  /** Leitura: inclui o suporte da plataforma (só leitura). */
  private async turmaVisivel(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    return this.acesso.assertPodeVerTurma(ator, turmaId);
  }

  private async turmaAutorizada(
    atorId: number,
    turmaId: number,
  ): Promise<Turma> {
    const ator = await this.acesso.carregarAtor(atorId);
    return this.acesso.assertPodeEditarJornada(ator, turmaId);
  }

  private async autorizarProfessor(atorId: number, salaId: string) {
    const sala = await this.store.ler(salaId);
    if (!sala) throw new AoVivoErro(SALA_DO_PROFESSOR_NAO_ENCONTRADA);
    try {
      await this.turmaAutorizada(atorId, sala.turmaId);
    } catch {
      throw new AoVivoErro(SALA_DO_PROFESSOR_NAO_ENCONTRADA);
    }
  }

  /** Código de 6 dígitos único entre as salas abertas (SET NX no Redis). */
  private async reservarCodigo(salaId: string): Promise<string> {
    for (let tentativa = 0; tentativa < 20; tentativa++) {
      const candidato = gerarCodigo();
      if (await this.store.reservarCodigo(candidato, salaId, TTL_SALA_SEGUNDOS))
        return candidato;
    }
    throw new ConflictException(
      'Não foi possível gerar o código agora. Tente de novo.',
    );
  }

  /** Uma sala aberta por turma; reserva órfã (sala expirada ou encerrada) é liberada. */
  private async reservarTurma(turmaId: number, salaId: string) {
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const ocupada = await this.store.reservarTurma(
        turmaId,
        salaId,
        TTL_SALA_SEGUNDOS,
      );
      if (!ocupada) return;
      const existente = await this.store.ler(ocupada);
      if (existente && existente.fase !== 'encerrada')
        throw new ConflictException(SALA_ABERTA_NA_TURMA);
      await this.store.liberarTurma(turmaId, ocupada);
    }
    throw new ConflictException(SALA_ABERTA_NA_TURMA);
  }
}
