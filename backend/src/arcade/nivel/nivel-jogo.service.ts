import { Inject, Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { Turma } from '../../turma/entities/turma.entity';
import { TurmaAluno } from '../../turma/entities/turma-aluno.entity';
import { Usuario } from '../../usuario/usuario.entity';
import { ArcadeNivelAluno } from '../entities/arcade-nivel-aluno.entity';
import type { ArcadeRun } from '../entities/arcade-run.entity';
import {
  DificuldadePartida,
  FAIXA_PADRAO,
  FaixaEtaria,
  NivelJogo,
  TravasDaTurma,
  aplicarPartida,
  dificuldadeDaPartida,
  ehFaixaEtaria,
  ehNivelJogo,
  faixaOuPadrao,
  historicoValido,
  travaDoJogo,
} from './nivel-regras';

/** Faixa e travas da turma ativa do aluno; sem turma, 9 a 10 anos e sem trava. */
export interface ConfiguracaoDaTurma extends TravasDaTurma {
  faixa: FaixaEtaria;
}

const SEM_TURMA: ConfiguracaoDaTurma = {
  faixa: FAIXA_PADRAO,
  nivel_jogos: null,
  niveis_jogos: null,
};

/** Mudança de nível devolvida no resultado da partida (o aluno só vê quando sobe). */
export interface NivelDaPartida {
  nivel: NivelJogo;
  anterior: NivelJogo;
  subiu: boolean;
}

function lerJson(valor: unknown): unknown {
  if (typeof valor !== 'string') return valor;
  try {
    return JSON.parse(valor) as unknown;
  } catch {
    return null;
  }
}

function travasPorJogo(valor: unknown): Record<string, number> | null {
  const objeto = lerJson(valor);
  if (!objeto || typeof objeto !== 'object' || Array.isArray(objeto))
    return null;
  return Object.fromEntries(
    Object.entries(objeto as Record<string, unknown>).filter(
      (entrada): entrada is [string, NivelJogo] => ehNivelJogo(entrada[1]),
    ),
  );
}

/**
 * Nível dos jogos no servidor: o cliente nunca escolhe a dificuldade da partida pontuada.
 * Lê a turma ativa do aluno (mesma escola) e o nível guardado em `arcade_nivel_aluno`.
 */
@Injectable()
export class NivelJogoService {
  constructor(@Inject('DATA_SOURCE') private readonly source: DataSource) {}

  async configuracao(
    usuarioId: number,
    manager: EntityManager = this.source.manager,
  ): Promise<ConfiguracaoDaTurma> {
    const linha = await manager
      .getRepository(TurmaAluno)
      .createQueryBuilder('ta')
      .innerJoin(Turma, 't', 't.id = ta.turma_id AND t.ativa = :ativa', {
        ativa: true,
      })
      .innerJoin(
        Usuario,
        'u',
        'u.id = ta.usuario_id AND u.empresa_id = t.empresa_id',
      )
      .select('t.faixa_etaria', 'faixa_etaria')
      .addSelect('t.nivel_jogos', 'nivel_jogos')
      .addSelect('t.niveis_jogos', 'niveis_jogos')
      .where('ta.usuario_id = :usuarioId', { usuarioId })
      .getRawOne<{
        faixa_etaria: unknown;
        nivel_jogos: unknown;
        niveis_jogos: unknown;
      }>();
    if (!linha) return SEM_TURMA;
    const nivel = Number(linha.nivel_jogos);
    return {
      faixa: faixaOuPadrao(linha.faixa_etaria),
      nivel_jogos: ehNivelJogo(nivel) ? nivel : null,
      niveis_jogos: travasPorJogo(linha.niveis_jogos),
    };
  }

  /** Nível de cada jogo para o aluno (card do jogo e start). */
  async dificuldades(
    usuarioId: number,
    slugs: string[],
    manager: EntityManager = this.source.manager,
  ): Promise<Map<string, DificuldadePartida>> {
    const resultado = new Map<string, DificuldadePartida>();
    if (!slugs.length) return resultado;
    const turma = await this.configuracao(usuarioId, manager);
    const salvos = await manager.getRepository(ArcadeNivelAluno).find({
      where: { usuario_id: usuarioId, game_key: In(slugs) },
    });
    const porJogo = new Map(salvos.map((item) => [item.game_key, item.nivel]));
    for (const slug of slugs) {
      const salvo = Number(porJogo.get(slug));
      resultado.set(
        slug,
        dificuldadeDaPartida(
          ehNivelJogo(salvo) ? salvo : null,
          turma.faixa,
          travaDoJogo(turma, slug),
        ),
      );
    }
    return resultado;
  }

  async dificuldade(
    usuarioId: number,
    slug: string,
    manager?: EntityManager,
  ): Promise<DificuldadePartida> {
    return (await this.dificuldades(usuarioId, [slug], manager)).get(slug)!;
  }

  /**
   * Registra a partida concluída e ajusta o nível do aluno, na transação da conclusão
   * (sob a trava do aluno). Idempotente pelo id da partida no histórico.
   */
  async registrar(
    manager: EntityManager,
    run: ArcadeRun,
    acerto: number,
  ): Promise<NivelDaPartida> {
    const dificuldade =
      run.dificuldade && ehFaixaEtaria(run.dificuldade.faixa)
        ? run.dificuldade
        : await this.dificuldade(run.usuario_id, run.slug, manager);
    const repository = manager.getRepository(ArcadeNivelAluno);
    const salvo = await repository.findOneBy({
      usuario_id: run.usuario_id,
      game_key: run.slug,
    });
    const nivelSalvo = Number(salvo?.nivel);
    const adaptado = aplicarPartida(
      salvo && ehNivelJogo(nivelSalvo)
        ? {
            nivel: nivelSalvo,
            historico: historicoValido(lerJson(salvo.historico)),
          }
        : null,
      { ...dificuldade, run: run.id, acerto },
    );
    if (!adaptado.repetida)
      await repository.save({
        usuario_id: run.usuario_id,
        game_key: run.slug,
        nivel: adaptado.estado.nivel,
        historico: adaptado.estado.historico,
      });
    return {
      nivel: adaptado.estado.nivel,
      anterior: adaptado.anterior,
      subiu: adaptado.subiu,
    };
  }
}
