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

  /** Apelido para os colegas (regra S10: nunca o nome real). */
  private async apelidoSePuderEntrar(
    usuarioId: number,
    sala: SalaEstado,
  ): Promise<string> {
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
    const daTurma =
      !!usuario?.active &&
      usuario.role === Role.USER &&
      usuario.empresa_id === sala.empresaId &&
      vinculo?.turma_id === sala.turmaId;
    if (!daTurma) throw new AoVivoErro(SALA_NAO_ENCONTRADA);
    return rankDisplayName(usuario.nickname, usuario.id).slice(0, 40);
  }
}
