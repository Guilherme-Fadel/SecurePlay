import { Inject, Injectable, Logger } from '@nestjs/common';
import { Brackets, DataSource, EntityManager } from 'typeorm';
import { CLAUSULA_ESCAPE_LIKE, padraoLike } from '../common/utils/like';
import { AdminAuditEvent } from './entities/admin-audit-event.entity';
import { erroParaLog } from '../common/utils/erro-log';
import {
  aplicarOrdenacaoDaGrid,
  type PedidoDeOrdenacao,
} from '../common/utils/ordenacao-grid';

export interface FiltrosAuditoria {
  acao?: string;
  pessoa?: string;
  /** AAAA-MM-DD, horário de Brasília. */
  de?: string;
  ate?: string;
}

const LIMITE_EXPORTACAO = 10000;

@Injectable()
export class AdminAuditService {
  private readonly logger = new Logger(AdminAuditService.name);

  constructor(@Inject('DATA_SOURCE') private readonly dataSource: DataSource) {}

  async registrar(
    evento: {
      empresaId: number;
      atorId: number;
      acao: string;
      alvoTipo: string;
      alvoId?: number | null;
      detalhes?: Record<string, unknown> | null;
    },
    manager?: EntityManager,
  ) {
    const registro = {
      empresa_id: evento.empresaId,
      ator_id: evento.atorId,
      acao: evento.acao,
      alvo_tipo: evento.alvoTipo,
      alvo_id: evento.alvoId ?? null,
      detalhes: evento.detalhes ?? null,
    };
    // Dentro de uma transação o evento faz parte da escrita: falhar desfaz tudo.
    if (manager) {
      await manager.getRepository(AdminAuditEvent).save(registro);
      return;
    }
    try {
      await this.dataSource.getRepository(AdminAuditEvent).save(registro);
    } catch (error) {
      this.logger.error(
        `Falha ao registrar evento administrativo: ${erroParaLog(error)}`,
      );
    }
  }

  /** Eventos da empresa, do mais novo ao mais antigo, com filtros por ação, pessoa e período. */
  async listarDaEmpresa(
    empresaId: number,
    page = 1,
    pageSize = 25,
    filtros: FiltrosAuditoria = {},
    ordenacao?: PedidoDeOrdenacao,
  ) {
    const safePage = Math.max(1, Math.floor(page));
    const safePageSize = Math.min(100, Math.max(1, Math.floor(pageSize)));
    const consulta = this.consultaDeEventos(empresaId, filtros);
    if (
      !aplicarOrdenacaoDaGrid(
        consulta,
        ordenacao,
        { date: 'evento.created_at', actor: 'ator.name', event: 'evento.acao' },
        'evento.id',
        { vaziosNoFim: false },
      )
    )
      consulta
        .orderBy('evento.created_at', 'DESC')
        .addOrderBy('evento.id', 'DESC');
    const [eventos, total] = await consulta
      .skip((safePage - 1) * safePageSize)
      .take(safePageSize)
      .getManyAndCount();
    return {
      items: eventos.map((evento) => this.paraResposta(evento)),
      page: safePage,
      pageSize: safePageSize,
      total,
      totalPages: Math.ceil(total / safePageSize),
    };
  }

  /** Todos os eventos do filtro (até o limite), para exportar em planilha. */
  async listarParaExportar(
    empresaId: number | null,
    filtros: FiltrosAuditoria = {},
  ) {
    const eventos = await this.consultaDeEventos(empresaId, filtros)
      .orderBy('evento.created_at', 'DESC')
      .addOrderBy('evento.id', 'DESC')
      .take(LIMITE_EXPORTACAO)
      .getMany();
    return eventos.map((evento) => this.paraResposta(evento));
  }

  private consultaDeEventos(
    empresaId: number | null,
    filtros: FiltrosAuditoria,
  ) {
    const consulta = this.dataSource
      .getRepository(AdminAuditEvent)
      .createQueryBuilder('evento')
      .leftJoinAndSelect('evento.ator', 'ator')
      .where(empresaId === null ? '1 = 1' : 'evento.empresa_id = :empresaId', {
        empresaId,
      });
    const acao = this.texto(filtros.acao)?.slice(0, 80);
    if (acao) consulta.andWhere('evento.acao = :acao', { acao });
    const pessoa = this.texto(filtros.pessoa)?.slice(0, 100);
    if (pessoa)
      consulta.andWhere(
        new Brackets((onde) =>
          onde
            .where(`ator.name LIKE :pessoa ${CLAUSULA_ESCAPE_LIKE}`, {
              pessoa: padraoLike(pessoa),
            })
            .orWhere(`ator.email LIKE :pessoa ${CLAUSULA_ESCAPE_LIKE}`, {
              pessoa: padraoLike(pessoa),
            }),
        ),
      );
    const de = this.data(this.texto(filtros.de));
    if (de) consulta.andWhere('evento.created_at >= :de', { de });
    const ate = this.data(this.texto(filtros.ate));
    if (ate)
      consulta.andWhere('evento.created_at < :ate', {
        ate: new Date(ate.getTime() + 86400000),
      });
    return consulta;
  }

  /** Filtros chegam da query string; repetir o parâmetro gera lista, que é ignorada. */
  private texto(valor: unknown) {
    return typeof valor === 'string' ? valor.trim() : undefined;
  }

  private data(valor?: string) {
    if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
    const data = new Date(`${valor}T00:00:00-03:00`);
    return Number.isNaN(data.getTime()) ? null : data;
  }

  private paraResposta(evento: AdminAuditEvent) {
    return {
      id: evento.id,
      empresa_id: evento.empresa_id,
      acao: evento.acao,
      alvo_tipo: evento.alvo_tipo,
      alvo_id: evento.alvo_id,
      detalhes: evento.detalhes,
      created_at: evento.created_at,
      ator: evento.ator
        ? {
            id: evento.ator.id,
            name: evento.ator.name,
            email: evento.ator.email,
          }
        : null,
    };
  }
}
