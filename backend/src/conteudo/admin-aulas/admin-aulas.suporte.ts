import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { Usuario } from '../../usuario/usuario.entity';
import { Aula } from '../aula/aula.entity';
import { Modulo } from '../modulo/modulo.entity';
import { AulaVersao, StatusVersao } from '../aula-versao/aula-versao.entity';
import { Coletor } from '../aula-documento/aula-documento.coletor';
import type { AulaMetadadosDto } from './admin-aulas.dto';

/** Ações de auditoria do construtor de aulas. */
export type AcaoAula =
  | 'aula.criada'
  | 'aula.metadados'
  | 'aula.publicada'
  | 'aula.despublicada'
  | 'aula.restaurada'
  | 'aula.excluida'
  | 'aula.reordenada'
  | 'modulo.criado'
  | 'modulo.atualizado'
  | 'modulo.excluido'
  | 'bncc.criada'
  | 'bncc.atualizada'
  | 'plano_aula.publicado';

/**
 * Limpa os textos dos metadados com as mesmas regras do documento
 * (sem HTML, sem controles nem invisíveis). Lança 400 com os campos problemáticos.
 */
export function limparMetadados(dto: AulaMetadadosDto): Partial<Aula> {
  const c = new Coletor(1);
  const saida: Partial<Aula> = {};
  if (dto.title !== undefined) saida.title = c.texto(dto.title, 'title', 150);
  if (dto.description !== undefined) {
    saida.description = c.texto(dto.description, 'description', 1000, true);
  }
  if (dto.section_name !== undefined) {
    saida.section_name = c.texto(dto.section_name, 'section_name', 100);
  }
  if (dto.type !== undefined) saida.type = dto.type;
  if (dto.xp !== undefined) saida.xp = dto.xp;
  if (dto.duration !== undefined) saida.duration = dto.duration;
  if (saida.title !== undefined && !saida.title) {
    c.erro('title', 'Informe o título da aula');
  }
  if (c.erros.length) {
    throw new BadRequestException({
      message: 'Revise os dados da aula',
      erros: c.erros,
    });
  }
  return saida;
}

/** XP total do módulo = soma do XP das aulas dele. Chamado sempre que uma aula muda. */
export async function recalcularXpModulo(
  manager: EntityManager,
  moduloId: number,
): Promise<void> {
  const [linha] = await manager.query<{ total: string | number | null }[]>(
    'SELECT COALESCE(SUM(`xp`), 0) AS total FROM `aula` WHERE `modulo_id` = ?',
    [moduloId],
  );
  await manager
    .getRepository(Modulo)
    .update({ id: moduloId }, { xp_total: Number(linha?.total ?? 0) });
}

/** Aula travada para escrita dentro da transação. */
export async function aulaTravada(
  manager: EntityManager,
  aulaId: number,
): Promise<Aula> {
  const aula = await manager.getRepository(Aula).findOne({
    where: { id: aulaId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!aula) throw new NotFoundException('Aula não encontrada');
  return aula;
}

export function rascunhoDa(
  manager: EntityManager,
  aulaId: number,
  travar = false,
): Promise<AulaVersao | null> {
  return manager.getRepository(AulaVersao).findOne({
    where: { aula_id: aulaId, status: StatusVersao.RASCUNHO },
    order: { id: 'DESC' },
    ...(travar ? { lock: { mode: 'pessimistic_write' as const } } : {}),
  });
}

/**
 * Reescreve `order` das aulas do módulo na sequência dada. Passa por valores
 * negativos para não esbarrar no índice único (modulo_id, order) no meio da troca.
 */
export async function renumerarAulas(
  manager: EntityManager,
  idsEmOrdem: number[],
): Promise<void> {
  const repo = manager.getRepository(Aula);
  for (const [i, id] of idsEmOrdem.entries()) {
    await repo.update({ id }, { order: -(i + 1) });
  }
  for (const [i, id] of idsEmOrdem.entries()) {
    await repo.update({ id }, { order: i + 1 });
  }
}

@Injectable()
export class AuditoriaAulas {
  constructor(private readonly audit: AdminAuditService) {}

  /** Registra na empresa do próprio administrador, dentro da transação. */
  async registrar(
    manager: EntityManager,
    atorId: number,
    acao: AcaoAula,
    aulaId: number,
    detalhes: Record<string, unknown> = {},
    alvoTipo: 'aula' | 'modulo' | 'bncc' | 'plano_aula' = 'aula',
  ): Promise<void> {
    const ator = await manager.getRepository(Usuario).findOne({
      where: { id: atorId },
      select: { id: true, empresa_id: true },
    });
    if (!ator?.empresa_id) return;
    await this.audit.registrar(
      {
        empresaId: ator.empresa_id,
        atorId,
        acao,
        alvoTipo,
        alvoId: aulaId,
        detalhes,
      },
      manager,
    );
  }
}
