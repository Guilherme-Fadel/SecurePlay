import { EntityManager } from 'typeorm';
import { Empresa } from '../empresa/empresa.entity';
import { Usuario } from '../usuario/usuario.entity';
import { Turma } from '../turma/entities/turma.entity';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { Certificado } from './certificado.entity';

export const CERTIFICADO_NAO_ENCONTRADO = 'Certificado não encontrado';
export const ALUNO_NAO_ENCONTRADO = 'Aluno não encontrado';
export const CERTIFICADO_INDISPONIVEL =
  'O certificado sai quando todas as aulas do módulo forem concluídas';

/** Linha da consulta de progresso por módulo (o driver pode devolver número como texto). */
export interface ProgressoDoModulo {
  modulo_id: number | string;
  titulo: string;
  total: number | string;
  feitas: number | string | null;
  ultima: Date | string | null;
}

export interface ModuloConcluido {
  moduloId: number;
  titulo: string;
  concluidoEm: Date | null;
}

/**
 * Elegível = módulo ativo com ao menos uma aula ativa e todas as aulas ativas
 * concluídas pelo aluno. Mesma contagem do bônus de módulo (AulaService).
 */
export function modulosConcluidos(
  linhas: ProgressoDoModulo[],
): ModuloConcluido[] {
  return linhas
    .filter((linha) => {
      const total = Number(linha.total);
      return total > 0 && Number(linha.feitas ?? 0) >= total;
    })
    .map((linha) => ({
      moduloId: Number(linha.modulo_id),
      titulo: String(linha.titulo),
      concluidoEm: linha.ultima ? new Date(linha.ultima) : null,
    }));
}

/** Aulas ativas de módulos ativos contra as aulas concluídas pelo aluno. */
export const SQL_PROGRESSO = `SELECT a.modulo_id AS modulo_id, m.title AS titulo,
  COUNT(a.id) AS total, COUNT(ua.id) AS feitas, MAX(ua.completed_at) AS ultima
  FROM aula a
  INNER JOIN modulo m ON m.id = a.modulo_id AND m.active = TRUE
  LEFT JOIN usuario_aula ua
    ON ua.aula_id = a.id AND ua.usuario_id = ? AND ua.completed = TRUE
  WHERE a.active = TRUE`;

export interface CertificadoVisao {
  id: number;
  codigo: string;
  modulo_id: number;
  nome_aluno: string;
  turma_nome: string | null;
  escola_nome: string | null;
  modulo_titulo: string;
  concluido_em: Date;
  emitido_em: Date;
  revogado: boolean;
  revogado_em: Date | null;
}

export interface VerificacaoPublica {
  codigo: string;
  situacao: 'valido' | 'revogado';
  modulo: string;
  escola: string | null;
  /** AAAA-MM-DD no horário de Brasília. */
  concluido_em: string;
  iniciais: string;
}

export function visao(certificado: Certificado): CertificadoVisao {
  return {
    id: certificado.id,
    codigo: certificado.codigo,
    modulo_id: certificado.modulo_id,
    nome_aluno: certificado.nome_aluno,
    turma_nome: certificado.turma_nome,
    escola_nome: certificado.escola_nome,
    modulo_titulo: certificado.modulo_titulo,
    concluido_em: certificado.concluido_em,
    emitido_em: certificado.emitido_em,
    revogado: !!certificado.revogado_em,
    revogado_em: certificado.revogado_em,
  };
}

/** Turma ativa e escola no momento da emissão (nomes congelados no certificado). */
export async function contextoDaEmissao(
  manager: EntityManager,
  usuario: Pick<Usuario, 'id' | 'empresa_id'>,
) {
  const vinculo = await manager
    .getRepository(TurmaAluno)
    .findOne({ where: { usuario_id: usuario.id } });
  const turma = vinculo
    ? await manager
        .getRepository(Turma)
        .findOne({ where: { id: vinculo.turma_id, ativa: true } })
    : null;
  const escola = usuario.empresa_id
    ? await manager
        .getRepository(Empresa)
        .findOne({ where: { id: usuario.empresa_id } })
    : null;
  return {
    turma_nome: turma?.nome ?? null,
    escola_nome: escola?.nome ?? null,
  };
}
