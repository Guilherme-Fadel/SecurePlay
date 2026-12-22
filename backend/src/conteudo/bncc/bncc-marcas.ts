import { BadRequestException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { AulaBncc } from './aula-bncc.entity';
import { BnccHabilidade } from './bncc-habilidade.entity';
import { resumoDaHabilidade, type HabilidadeResumo } from './bncc.service';

/**
 * Marcação de habilidades da BNCC nas versões das aulas e nos planos (R8/P6).
 * Funções sobre o `EntityManager` de quem chama, para rodar dentro da mesma
 * transação do rascunho ou da publicação.
 */

/** Habilidades pelos ids, na ordem do código (para mostrar as marcadas). */
export async function habilidadesPorIds(
  manager: EntityManager,
  ids: readonly number[],
): Promise<HabilidadeResumo[]> {
  if (!ids.length) return [];
  const lista = await manager
    .getRepository(BnccHabilidade)
    .find({ where: { id: In([...ids]) } });
  return lista
    .map(resumoDaHabilidade)
    .sort((a, b) =>
      a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }),
    );
}

/**
 * Confere ids recebidos para marcar: precisam existir e estar ativos. Uma
 * habilidade desativada depois de marcada pode continuar (`jaMarcadas`).
 */
export async function conferirHabilidades(
  manager: EntityManager,
  ids: readonly number[],
  jaMarcadas: readonly number[] = [],
  campo = 'bncc',
): Promise<void> {
  if (!ids.length) return;
  const achadas = await manager
    .getRepository(BnccHabilidade)
    .find({ where: { id: In([...ids]) }, select: { id: true, ativo: true } });
  const validas = new Set(
    achadas
      .filter((h) => h.ativo || jaMarcadas.includes(h.id))
      .map((h) => h.id),
  );
  if (ids.some((id) => !validas.has(id)))
    throw new BadRequestException({
      message: 'Revise as habilidades da BNCC',
      erros: [
        {
          caminho: campo,
          mensagem: 'Habilidade inexistente ou desativada no catálogo',
        },
      ],
    });
}

export async function marcasDaVersao(
  manager: EntityManager,
  versaoId: number,
): Promise<number[]> {
  const linhas = await manager
    .getRepository(AulaBncc)
    .find({ where: { aula_versao_id: versaoId } });
  return linhas.map((l) => l.habilidade_id).sort((a, b) => a - b);
}

/** Troca as habilidades de uma versão da aula. */
export async function gravarMarcas(
  manager: EntityManager,
  versaoId: number,
  ids: readonly number[],
): Promise<void> {
  const repo = manager.getRepository(AulaBncc);
  await repo.delete({ aula_versao_id: versaoId });
  if (ids.length)
    await repo.insert(
      ids.map((habilidade_id) => ({ aula_versao_id: versaoId, habilidade_id })),
    );
}

/** Restaurar uma versão leva junto as habilidades dela. */
export async function copiarMarcas(
  manager: EntityManager,
  deVersaoId: number,
  paraVersaoId: number,
): Promise<void> {
  await gravarMarcas(
    manager,
    paraVersaoId,
    await marcasDaVersao(manager, deVersaoId),
  );
}
