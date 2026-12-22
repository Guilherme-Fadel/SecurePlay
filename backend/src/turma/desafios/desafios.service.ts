import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { Turma } from '../entities/turma.entity';
import { Ator, TurmaAcessoService } from '../turma-acesso.service';
import { Paginado, normalizarPaginacao } from '../turma-consultas';
import { validarJogo } from '../tarefas/tarefas-validacao';
import { TurmaDesafio } from './turma-desafio.entity';
import {
  podeCancelar,
  podeEditarMeta,
  validarMeta,
  validarSemana,
} from './desafios-regras';
import { ProgressoDesafio, progressoAoVivo } from './desafios-progresso';
import {
  Contribuicao,
  DesafioResumo,
  OpcoesDeDesafio,
  carregarDesafio,
  maioresContribuicoes,
  montarResumo,
  nomesDosJogos,
  opcoesDaTurma,
} from './desafios-leitura';
import {
  CriarDesafioDto,
  EditarDesafioDto,
  ListarDesafiosDto,
} from './desafios.dto';
import { DesafiosAvaliacaoService } from './desafios-avaliacao.service';

export type {
  Contribuicao,
  DesafioResumo,
  OpcoesDeDesafio,
} from './desafios-leitura';

export const JA_TEM_DESAFIO = 'A turma já tem um desafio nesta semana';

type Escrita = (
  manager: EntityManager,
  turma: Turma,
  ator: Ator,
) => Promise<TurmaDesafio>;

function duplicado(error: unknown): boolean {
  const codigo = (error as { code?: string; driverError?: { code?: string } })
    ?.code;
  const doDriver = (error as { driverError?: { code?: string } })?.driverError
    ?.code;
  return codigo === 'ER_DUP_ENTRY' || doDriver === 'ER_DUP_ENTRY';
}

/** Desafio da semana da turma: professor vinculado, admin da escola e plataforma. */
@Injectable()
export class DesafiosService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly audit: AdminAuditService,
    private readonly avaliacao: DesafiosAvaliacaoService,
  ) {}

  /** Jogos liberados, semanas que podem ser escolhidas e meta sugerida (2 por aluno ativo). */
  async opcoes(atorId: number, turmaId: number): Promise<OpcoesDeDesafio> {
    const turma = await this.turmaVisivel(atorId, turmaId);
    return opcoesDaTurma(this.dataSource.manager, turma, new Date());
  }

  /** Semana mais recente primeiro (próximas, atual e histórico com as medalhas). */
  async listar(
    atorId: number,
    turmaId: number,
    filtros: ListarDesafiosDto,
  ): Promise<Paginado<DesafioResumo>> {
    const turma = await this.turmaVisivel(atorId, turmaId);
    const { page, pageSize } = normalizarPaginacao(filtros);
    const [desafios, total] = await this.dataSource
      .getRepository(TurmaDesafio)
      .findAndCount({
        where: { turma_id: turma.id },
        order: { semana_inicio: 'DESC', id: 'DESC' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
    return {
      items: await this.resumir(turma, desafios),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  /** Progresso do desafio e as maiores contribuições (nome real só para a gestão). */
  async detalhe(
    atorId: number,
    turmaId: number,
    desafioId: number,
  ): Promise<{ desafio: DesafioResumo; contribuicoes: Contribuicao[] }> {
    const turma = await this.turmaVisivel(atorId, turmaId);
    const manager = this.dataSource.manager;
    let desafio = await carregarDesafio(manager, turma.id, desafioId);
    let aoVivo = await this.aoVivo(desafio, turma);
    if (aoVivo && aoVivo.total >= desafio.meta) {
      // Meta alcançada e ainda sem fechamento: conclui agora (idempotente).
      if (await this.avaliacao.avaliar(desafio.id)) {
        desafio = await carregarDesafio(manager, turma.id, desafioId);
        aoVivo = await this.aoVivo(desafio, turma);
      }
    }
    const porAluno =
      aoVivo?.porAluno ??
      (desafio.status === 'cancelado' || desafio.comeca_em > new Date()
        ? new Map<number, number>()
        : (await progressoAoVivo(manager, desafio, turma.empresa_id)).porAluno);
    const contribuicoes = await maioresContribuicoes(manager, turma, porAluno);
    const jogos = await nomesDosJogos(manager, [desafio.game_key]);
    return {
      desafio: montarResumo(desafio, jogos, aoVivo, new Date()),
      contribuicoes,
    };
  }

  async criar(
    atorId: number,
    turmaId: number,
    dto: CriarDesafioDto,
  ): Promise<DesafioResumo> {
    const agora = new Date();
    validarMeta(dto.meta);
    const semana = validarSemana(dto.semana_inicio, agora);
    const resumo = await this.escrever(
      atorId,
      turmaId,
      true,
      async (manager, turma, ator) => {
        const { game_key } = (await validarJogo(
          manager,
          turma,
          dto.game_key,
        )) as { game_key: string };
        const repositorio = manager.getRepository(TurmaDesafio);
        // Turma travada: duas criações para a mesma semana não passam juntas.
        if (
          await repositorio.exists({
            where: { turma_id: turma.id, semana_ativa: dto.semana_inicio },
          })
        )
          throw new ConflictException(JA_TEM_DESAFIO);
        let desafio: TurmaDesafio;
        try {
          desafio = await repositorio.save(
            repositorio.create({
              turma_id: turma.id,
              criado_por: ator.id,
              game_key,
              meta: dto.meta,
              semana_inicio: dto.semana_inicio,
              semana_ativa: dto.semana_inicio,
              comeca_em: semana.comecaEm,
              termina_em: semana.terminaEm,
              status: 'em_andamento',
              concluido_em: null,
              total_final: null,
              aviso_inicio_em: null,
              aviso_conclusao_em: null,
            }),
          );
        } catch (error) {
          if (duplicado(error)) throw new ConflictException(JA_TEM_DESAFIO);
          throw error;
        }
        await this.registrar(manager, ator.id, turma, 'turma.desafio_criado', {
          desafio_id: desafio.id,
          game_key: desafio.game_key,
          meta: desafio.meta,
          semana_inicio: desafio.semana_inicio,
        });
        return desafio;
      },
    );
    // Sino só depois do commit; falha aqui não desfaz o desafio (o agendador tenta de novo).
    if (resumo.situacao === 'em_andamento')
      await this.avaliacao.avisarInicio([resumo.id]);
    return resumo;
  }

  /** Só a meta, e só antes de a semana começar. */
  async editar(
    atorId: number,
    turmaId: number,
    desafioId: number,
    dto: EditarDesafioDto,
  ): Promise<DesafioResumo> {
    validarMeta(dto.meta);
    return this.escrever(
      atorId,
      turmaId,
      true,
      async (manager, turma, ator) => {
        const desafio = await carregarDesafio(
          manager,
          turma.id,
          desafioId,
          true,
        );
        if (!podeEditarMeta(desafio, new Date()))
          throw new ConflictException(
            'A meta só pode mudar antes de a semana do desafio começar',
          );
        const anterior = desafio.meta;
        desafio.meta = dto.meta;
        await manager.getRepository(TurmaDesafio).save(desafio);
        await this.registrar(
          manager,
          ator.id,
          turma,
          'turma.desafio_alterado',
          { desafio_id: desafio.id, meta_anterior: anterior, meta: dto.meta },
        );
        return desafio;
      },
    );
  }

  /** Cancelamento lógico de um desafio que ainda não terminou; libera a semana para outro. */
  async cancelar(
    atorId: number,
    turmaId: number,
    desafioId: number,
  ): Promise<DesafioResumo> {
    return this.escrever(
      atorId,
      turmaId,
      false,
      async (manager, turma, ator) => {
        const desafio = await carregarDesafio(
          manager,
          turma.id,
          desafioId,
          true,
        );
        if (desafio.status === 'cancelado')
          throw new ConflictException('Desafio já cancelado');
        if (!podeCancelar(desafio, new Date()))
          throw new ConflictException('Este desafio já terminou');
        desafio.status = 'cancelado';
        desafio.semana_ativa = null;
        await manager.getRepository(TurmaDesafio).save(desafio);
        await this.registrar(
          manager,
          ator.id,
          turma,
          'turma.desafio_cancelado',
          { desafio_id: desafio.id },
        );
        return desafio;
      },
    );
  }

  /** Leitura: inclui o suporte da plataforma (só leitura). */
  private async turmaVisivel(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    return this.acesso.assertPodeVerTurma(ator, turmaId);
  }

  private async turmaAutorizada(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    return this.acesso.assertPodeEditarJornada(ator, turmaId);
  }

  /** Progresso ao vivo só para desafio em andamento já começado. */
  private async aoVivo(
    desafio: TurmaDesafio,
    turma: Turma,
  ): Promise<ProgressoDesafio | null> {
    if (
      desafio.status !== 'em_andamento' ||
      desafio.comeca_em.getTime() > Date.now()
    )
      return null;
    return progressoAoVivo(this.dataSource.manager, desafio, turma.empresa_id);
  }

  private async resumir(
    turma: Turma,
    desafios: TurmaDesafio[],
  ): Promise<DesafioResumo[]> {
    if (!desafios.length) return [];
    const agora = new Date();
    const jogos = await nomesDosJogos(
      this.dataSource.manager,
      desafios.map((d) => d.game_key),
    );
    return Promise.all(
      desafios.map(async (desafio) =>
        montarResumo(desafio, jogos, await this.aoVivo(desafio, turma), agora),
      ),
    );
  }

  /** Escrita com a linha da turma travada (pessimistic_write), como nas tarefas. */
  private async escrever(
    atorId: number,
    turmaId: number,
    exigeTurmaAtiva: boolean,
    trabalho: Escrita,
  ): Promise<DesafioResumo> {
    const ator = await this.acesso.carregarAtor(atorId);
    const { turma, desafio } = await this.dataSource.transaction(
      async (manager) => {
        const turma = await this.acesso.assertPodeEditarJornada(ator, turmaId, {
          manager,
          lock: true,
        });
        if (exigeTurmaAtiva && !turma.ativa)
          throw new ConflictException('Turma arquivada');
        return { turma, desafio: await trabalho(manager, turma, ator) };
      },
    );
    const [resumo] = await this.resumir(turma, [desafio]);
    return resumo;
  }

  private registrar(
    manager: EntityManager,
    atorId: number,
    turma: Turma,
    acao: string,
    detalhes: Record<string, unknown>,
  ) {
    return this.audit.registrar(
      {
        empresaId: turma.empresa_id,
        atorId,
        acao,
        alvoTipo: 'turma',
        alvoId: turma.id,
        detalhes,
      },
      manager,
    );
  }
}
