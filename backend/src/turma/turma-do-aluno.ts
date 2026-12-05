import { EntityManager } from 'typeorm';
import { Role } from '../auth/roles.enum';
import { Turma } from './entities/turma.entity';
import { TurmaAluno } from './entities/turma-aluno.entity';
import { TurmaAcessoService } from './turma-acesso.service';

/**
 * Turma ativa do aluno logado. Papel e escola vêm do banco; turma arquivada
 * ou de outra escola não mostra nada (`null`).
 */
export async function turmaDoAluno(
  manager: EntityManager,
  acesso: TurmaAcessoService,
  usuarioId: number,
): Promise<Turma | null> {
  const ator = await acesso.carregarAtor(usuarioId);
  if (ator.role !== Role.USER || !ator.empresa_id) return null;
  const vinculo = await manager
    .getRepository(TurmaAluno)
    .findOne({ where: { usuario_id: ator.id } });
  if (!vinculo) return null;
  const turma = await manager.getRepository(Turma).findOne({
    where: { id: vinculo.turma_id, empresa_id: ator.empresa_id },
  });
  return turma?.ativa ? turma : null;
}
