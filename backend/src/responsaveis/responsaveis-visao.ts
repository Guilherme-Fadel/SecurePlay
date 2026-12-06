import { NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Role } from '../auth/roles.enum';
import { Usuario } from '../usuario/usuario.entity';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { Turma } from '../turma/entities/turma.entity';
import { Ator, TurmaAcessoService } from '../turma/turma-acesso.service';
import { ResponsavelAluno } from './responsavel-aluno.entity';
import { ALUNO_NAO_ENCONTRADO, mascararEmail } from './responsaveis-regras';

export interface ResponsavelNaLista {
  id: number;
  email_mascarado: string;
  status: ResponsavelAluno['status'];
  /** Pendente sem e-mail enviado ainda (fila do limite diário). */
  na_fila: boolean;
  /** Pendente com o link de confirmação vencido. */
  confirmacao_vencida: boolean;
  confirmacao_enviada_em: string | null;
  confirmado_em: string | null;
  descadastrado_em: string | null;
  ultimo_resumo_em: string | null;
  criado_em: string;
}

export interface ResponsavelParaEditar extends ResponsavelNaLista {
  email: string;
}

const iso = (data: Date | null) => (data ? new Date(data).toISOString() : null);

export function naLista(
  linha: ResponsavelAluno,
  agora: Date,
): ResponsavelNaLista {
  const pendente = linha.status === 'pendente';
  return {
    id: linha.id,
    email_mascarado: mascararEmail(linha.email),
    status: linha.status,
    na_fila: pendente && !linha.confirmacao_enviada_em,
    confirmacao_vencida:
      pendente &&
      !!linha.confirmacao_expira_em &&
      new Date(linha.confirmacao_expira_em) <= agora,
    confirmacao_enviada_em: iso(linha.confirmacao_enviada_em),
    confirmado_em: iso(linha.confirmado_em),
    descadastrado_em: iso(linha.descadastrado_em),
    ultimo_resumo_em: iso(linha.ultimo_resumo_em),
    criado_em: iso(linha.created_at) ?? agora.toISOString(),
  };
}

export type Escopo = { ator: Ator; turma: Turma; aluno: Usuario };

/**
 * Escopo da gestão: a turma passa pelo TurmaAcessoService (professor vinculado,
 * admin da escola, plataforma) e o aluno precisa estar nela, ser aluno da mesma
 * escola e não estar anonimizado. Fora disso, 404 genérico.
 */
export async function alunoNoEscopo(
  manager: EntityManager,
  acesso: TurmaAcessoService,
  ids: { atorId: number; turmaId: number; alunoId: number },
): Promise<Escopo> {
  const { atorId, turmaId, alunoId } = ids;
  const ator = await acesso.carregarAtor(atorId, manager);
  const turma = await acesso.assertPodeEditarJornada(ator, turmaId, {
    manager,
  });
  const naoEncontrado = new NotFoundException(ALUNO_NAO_ENCONTRADO);
  const vinculo = await manager
    .getRepository(TurmaAluno)
    .findOne({ where: { usuario_id: alunoId, turma_id: turma.id } });
  if (!vinculo) throw naoEncontrado;
  const aluno = await manager
    .getRepository(Usuario)
    .findOne({ where: { id: alunoId } });
  if (
    !aluno ||
    aluno.role !== Role.USER ||
    aluno.empresa_id !== turma.empresa_id ||
    aluno.anonimizado_em
  )
    throw naoEncontrado;
  return { ator, turma, aluno };
}
