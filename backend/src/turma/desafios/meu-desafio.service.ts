import { Inject, Injectable } from '@nestjs/common';
import { DataSource, In, LessThanOrEqual, MoreThan } from 'typeorm';
import { Turma } from '../entities/turma.entity';
import { TurmaAcessoService } from '../turma-acesso.service';
import { turmaDoAluno } from '../turma-do-aluno';
import { TurmaDesafio } from './turma-desafio.entity';
import { ProgressoDesafio, progressoAoVivo } from './desafios-progresso';
import { nomesDosJogos } from './desafios-leitura';
import {
  TETO_POR_ALUNO,
  contribuicao,
  percentual,
  rotuloDaSemana,
} from './desafios-regras';
import { DesafiosAvaliacaoService } from './desafios-avaliacao.service';

const MEDALHAS_VISIVEIS = 12;

export interface DesafioDoAluno {
  id: number;
  game_key: string;
  jogo_nome: string;
  meta: number;
  /** Partidas da turma que contam (teto de 5 por aluno). */
  total: number;
  percentual: number;
  /** Partidas do próprio aluno que contam (até 5). */
  minhas_partidas: number;
  teto_por_aluno: number;
  termina_em: string;
  status: 'em_andamento' | 'concluido';
  concluido_em: string | null;
}

export interface MedalhaDaTurma {
  id: number;
  jogo_nome: string;
  semana_inicio: string;
  rotulo_semana: string;
  meta: number;
  concluido_em: string | null;
}

export interface MeuDesafio {
  atual: DesafioDoAluno | null;
  medalhas: MedalhaDaTurma[];
}

/**
 * Desafio da semana visto pelo aluno: só da turma ativa dele, só totais da
 * turma e a contribuição dele. Nenhum nome ou número de colega sai daqui.
 */
@Injectable()
export class MeuDesafioService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly avaliacao: DesafiosAvaliacaoService,
  ) {}

  async ver(usuarioId: number): Promise<MeuDesafio> {
    const manager = this.dataSource.manager;
    const turma = await turmaDoAluno(manager, this.acesso, usuarioId);
    if (!turma) return { atual: null, medalhas: [] };
    const atual = await this.atual(turma);
    const medalhas = await manager.getRepository(TurmaDesafio).find({
      where: { turma_id: turma.id, status: 'concluido' },
      order: { semana_inicio: 'DESC', id: 'DESC' },
      take: MEDALHAS_VISIVEIS,
    });
    const jogos = await nomesDosJogos(manager, [
      ...(atual ? [atual.desafio.game_key] : []),
      ...medalhas.map((m) => m.game_key),
    ]);
    return {
      atual: atual ? paraAluno(atual, jogos, usuarioId) : null,
      medalhas: medalhas.map((medalha) => ({
        id: medalha.id,
        jogo_nome: jogos.get(medalha.game_key) ?? 'Jogo',
        semana_inicio: medalha.semana_inicio,
        rotulo_semana: rotuloDaSemana(medalha.semana_inicio),
        meta: medalha.meta,
        concluido_em: medalha.concluido_em?.toISOString() ?? null,
      })),
    };
  }

  /** Desafio vigente da turma com o progresso ao vivo; meta alcançada conclui na hora. */
  private async atual(turma: Turma): Promise<Vigente | null> {
    const manager = this.dataSource.manager;
    const agora = new Date();
    const repositorio = manager.getRepository(TurmaDesafio);
    const desafio = await repositorio.findOne({
      where: {
        turma_id: turma.id,
        status: In(['em_andamento', 'concluido']),
        comeca_em: LessThanOrEqual(agora),
        termina_em: MoreThan(agora),
      },
      order: { comeca_em: 'DESC', id: 'DESC' },
    });
    if (!desafio) return null;
    const progresso = await progressoAoVivo(manager, desafio, turma.empresa_id);
    if (
      desafio.status !== 'em_andamento' ||
      progresso.total < desafio.meta ||
      !(await this.avaliacao.avaliar(desafio.id, agora))
    )
      return { desafio, progresso };
    const fechado = await repositorio.findOneByOrFail({ id: desafio.id });
    return {
      desafio: fechado,
      progresso: await progressoAoVivo(manager, fechado, turma.empresa_id),
    };
  }
}

interface Vigente {
  desafio: TurmaDesafio;
  progresso: ProgressoDesafio;
}

function paraAluno(
  { desafio, progresso }: Vigente,
  jogos: Map<string, string>,
  usuarioId: number,
): DesafioDoAluno {
  return {
    id: desafio.id,
    game_key: desafio.game_key,
    jogo_nome: jogos.get(desafio.game_key) ?? 'Jogo',
    meta: desafio.meta,
    total: progresso.total,
    percentual: percentual(progresso.total, desafio.meta),
    minhas_partidas: contribuicao(progresso.porAluno.get(usuarioId) ?? 0),
    teto_por_aluno: TETO_POR_ALUNO,
    termina_em: desafio.termina_em.toISOString(),
    status: desafio.status === 'concluido' ? 'concluido' : 'em_andamento',
    concluido_em: desafio.concluido_em?.toISOString() ?? null,
  };
}
