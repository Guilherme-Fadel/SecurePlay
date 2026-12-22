import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Role } from '../auth/roles.enum';
import { rankDisplayName } from '../dashboard/rank-key';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { Usuario } from '../usuario/usuario.entity';
import { CODIGO_REGEX, MAX_PARTICIPANTES } from './ao-vivo-regras';
import {
  AoVivoErro,
  MUITAS_TENTATIVAS,
  PERGUNTA_FECHADA,
  SALA_CHEIA,
  SALA_NAO_ENCONTRADA,
} from './ao-vivo-erros';
import { AoVivoMotor, segundosRestantes } from './ao-vivo-motor';
import type { SalaEstado } from './ao-vivo.tipos';
import type { VisaoAluno } from './ao-vivo.visoes';

/** Sala aberta da turma do aluno, para o aviso da Home (o código só vai para quem é da turma). */
export interface MinhaSalaAoVivo {
  sala: {
    id: string;
    codigo: string;
    fonte_titulo: string;
    fase: SalaEstado['fase'];
    /** Já entrou (e não foi tirado pelo professor). */
    estou_na_sala: boolean;
  } | null;
}

/** Lado do aluno no modo ao vivo: entrar pelo código e responder (sem XP nem moedas). */
@Injectable()
export class AoVivoAlunoService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly motor: AoVivoMotor,
  ) {}

  private get store() {
    return this.motor.store;
  }

  /**
   * Entrada pelo código: só aluno ativo, da escola e da turma da sala. Qualquer recusa
   * de escopo devolve a mesma mensagem genérica (o código não revela a turma).
   */
  async entrar(
    usuarioId: number,
    codigo: unknown,
  ): Promise<{ salaId: string; visao: VisaoAluno }> {
    if (!(await this.store.tentativaPermitida(usuarioId)))
      throw new AoVivoErro(MUITAS_TENTATIVAS);
    const sala = await this.salaDoCodigo(codigo);
    const apelido = await this.apelidoSePuderEntrar(usuarioId, sala);
    return this.motor.exclusivo(sala.id, async () => {
      const atual = await this.motor.lerViva(sala.id);
      const resultado = await this.store.entrar(
        sala.id,
        { usuarioId, apelido },
        MAX_PARTICIPANTES,
        segundosRestantes(atual, this.motor.agora()),
      );
      if (resultado === 'removido') throw new AoVivoErro(SALA_NAO_ENCONTRADA);
      if (resultado === 'cheia') throw new AoVivoErro(SALA_CHEIA);
      if (resultado === 'novo') await this.motor.publicarProfessor(atual);
      return {
        salaId: sala.id,
        visao: await this.motor.visaoDoAluno(atual, usuarioId),
      };
    });
  }

  /**
   * Sala aberta da turma do próprio aluno (usuário da sessão). Sem sala, aluno inativo,
   * sem turma ou tirado da sala pelo professor: `null` (não há como entrar).
   */
  async minhaSala(usuarioId: number): Promise<MinhaSalaAoVivo> {
    const aluno = await this.alunoDaTurma(usuarioId);
    if (!aluno) return { sala: null };
    const salaId = await this.store.salaDaTurma(aluno.turmaId);
    const sala = salaId ? await this.store.ler(salaId) : null;
    if (
      !sala ||
      sala.fase === 'encerrada' ||
      sala.turmaId !== aluno.turmaId ||
      sala.empresaId !== aluno.empresaId
    )
      return { sala: null };
    const eu = (await this.store.participantes(sala.id)).find(
      (p) => p.usuarioId === usuarioId,
    );
    if (eu?.removido) return { sala: null };
    return {
      sala: {
        id: sala.id,
        codigo: sala.codigo,
        fonte_titulo: sala.fonte.titulo,
        fase: sala.fase,
        estou_na_sala: !!eu,
      },
    };
  }

  /** Uma resposta por aluno por pergunta; tempo e pontos medidos no servidor. */
  async responder(
    usuarioId: number,
    salaId: string,
    indice: number,
    alternativa: number,
  ): Promise<VisaoAluno> {
    // Quem saiu da turma (ou da escola) no meio da sala não responde mais.
    await this.apelidoSePuderEntrar(
      usuarioId,
      await this.motor.lerViva(salaId),
    );
    return this.motor.exclusivo(salaId, async () => {
      const sala = await this.motor.lerViva(salaId);
      const ativos = await this.motor.ativos(salaId);
      if (!ativos.some((p) => p.usuarioId === usuarioId))
        throw new AoVivoErro(SALA_NAO_ENCONTRADA);
      await this.motor.fecharSeVenceu(sala);
      this.validarResposta(sala, indice, alternativa);
      const agora = this.motor.agora();
      const gravou = await this.store.responder(
        salaId,
        sala.indice,
        {
          usuarioId,
          alternativa,
          decorridoMs: Math.max(0, agora - (sala.abertaEm ?? agora)),
        },
        segundosRestantes(sala, agora),
      );
      if (!gravou) throw new AoVivoErro('Você já respondeu esta pergunta');
      const respostas = await this.store.respostas(salaId, sala.indice);
      const responderam = new Set(respostas.map((r) => r.usuarioId));
      // Todo mundo respondeu: fecha na hora, sem esperar o relógio.
      if (ativos.every((p) => responderam.has(p.usuarioId))) {
        await this.motor.fecharPergunta(sala);
        await this.motor.publicar(sala);
      } else await this.motor.publicarProfessor(sala);
      return this.motor.visaoDoAluno(sala, usuarioId);
    });
  }

  private validarResposta(
    sala: SalaEstado,
    indice: number,
    alternativa: number,
  ) {
    const pergunta = sala.perguntas[sala.indice];
    if (
      sala.fase !== 'pergunta' ||
      sala.pausada ||
      indice !== sala.indice ||
      !pergunta
    )
      throw new AoVivoErro(PERGUNTA_FECHADA);
    if (
      !Number.isInteger(alternativa) ||
      alternativa < 0 ||
      alternativa >= pergunta.alternativas.length
    )
      throw new AoVivoErro('Alternativa inválida');
  }

  private async salaDoCodigo(codigo: unknown): Promise<SalaEstado> {
    if (typeof codigo !== 'string' || !CODIGO_REGEX.test(codigo))
      throw new AoVivoErro(SALA_NAO_ENCONTRADA);
    const salaId = await this.store.salaDoCodigo(codigo);
    const sala = salaId ? await this.store.ler(salaId) : null;
    if (!sala || sala.fase === 'encerrada' || sala.codigo !== codigo)
      throw new AoVivoErro(SALA_NAO_ENCONTRADA);
    return sala;
  }

  /** Aluno ativo com turma: escola e turma vêm do banco, nunca do pedido. */
  private async alunoDaTurma(usuarioId: number): Promise<{
    empresaId: number;
    turmaId: number;
    nickname: string | null;
  } | null> {
    const [usuario, vinculo] = await Promise.all([
      this.dataSource.getRepository(Usuario).findOne({
        select: {
          id: true,
          role: true,
          active: true,
          empresa_id: true,
          nickname: true,
        },
        where: { id: usuarioId },
      }),
      this.dataSource
        .getRepository(TurmaAluno)
        .findOne({ where: { usuario_id: usuarioId } }),
    ]);
    if (
      !usuario?.active ||
      usuario.role !== Role.USER ||
      !usuario.empresa_id ||
      !vinculo
    )
      return null;
    return {
      empresaId: usuario.empresa_id,
      turmaId: vinculo.turma_id,
      nickname: usuario.nickname ?? null,
    };
  }

  /** Apelido para os colegas (regra S10: nunca o nome real). */
  private async apelidoSePuderEntrar(
    usuarioId: number,
    sala: SalaEstado,
  ): Promise<string> {
    const aluno = await this.alunoDaTurma(usuarioId);
    const daTurma =
      !!aluno &&
      aluno.empresaId === sala.empresaId &&
      aluno.turmaId === sala.turmaId;
    if (!daTurma) throw new AoVivoErro(SALA_NAO_ENCONTRADA);
    return rankDisplayName(aluno.nickname, usuarioId).slice(0, 40);
  }
}
