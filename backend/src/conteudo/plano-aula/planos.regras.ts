import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ErroDocumento } from '../aula-documento/aula-documento.coletor';
import { veTodaAEscola } from '../../auth/permissoes';
import type { Ator } from '../../turma/turma-acesso.service';
import type { PlanoAulaDocumento } from './plano-aula.contrato';
import { TITULO_PLANO_MAX, type TipoPlano } from './plano-aula.dto';
import { pendenciasPlano } from './plano-aula.validador';
import type { Plano } from './plano.entity';

export const PLANO_NAO_ENCONTRADO = 'Plano não encontrado';
export const SO_QUEM_ESCREVEU = 'Só quem escreveu o plano pode alterá-lo';
export const CONFLITO_PLANO =
  'O plano foi alterado em outra janela. Recarregue para ver a versão mais recente.';

export type AtorDaEscola = Ator & { empresa_id: number };

/** A biblioteca é da escola: contas sem escola (plataforma) não entram. */
export function atorDaEscola(ator: Ator): AtorDaEscola {
  if (ator.empresa_id === null)
    throw new ForbiddenException('Disponível só para contas de escola');
  return ator as AtorDaEscola;
}

/** Módulo ou aula que o plano cobre, como fica gravado no vínculo da turma. */
export function alvoDoPlano(
  plano: Pick<Plano, 'tipo' | 'modulo_id' | 'aula_id'>,
): { tipo: TipoPlano; alvo_id: number } {
  return plano.tipo === 'aula' && plano.aula_id
    ? { tipo: 'aula', alvo_id: plano.aula_id }
    : { tipo: 'modulo', alvo_id: plano.modulo_id };
}

export const ehAutor = (ator: Ator, plano: Pick<Plano, 'autor_id'>) =>
  plano.autor_id !== null && plano.autor_id === ator.id;

/** Quem escreveu lê; direção e coordenação leem os planos da escola inteira. */
export function podeLer(
  ator: Ator,
  plano: Pick<Plano, 'autor_id' | 'empresa_id'>,
): boolean {
  if (ator.empresa_id === null || ator.empresa_id !== plano.empresa_id)
    return false;
  return ehAutor(ator, plano) || veTodaAEscola(ator.role);
}

/** Excluir: quem escreveu, ou a gestão quando o autor não existe mais. */
export function podeExcluir(
  ator: Ator,
  plano: Pick<Plano, 'autor_id' | 'empresa_id'>,
): boolean {
  return (
    ehAutor(ator, plano) ||
    (plano.autor_id === null &&
      podeLer(ator, plano) &&
      veTodaAEscola(ator.role))
  );
}

/** Fora do escopo = 404; lê mas não pode escrever = 403. */
export function assertAutor(
  ator: Ator,
  plano: Pick<Plano, 'autor_id' | 'empresa_id'> | null,
): void {
  if (!plano || !podeLer(ator, plano))
    throw new NotFoundException(PLANO_NAO_ENCONTRADO);
  if (!ehAutor(ator, plano)) throw new ForbiddenException(SO_QUEM_ESCREVEU);
}

/** Tudo o que falta para salvar, título incluído. */
export function pendenciasDoPlano(
  titulo: string,
  doc: PlanoAulaDocumento,
): ErroDocumento[] {
  const erros: ErroDocumento[] = [];
  if (!titulo.trim())
    erros.push({ caminho: 'titulo', mensagem: 'Dê um nome ao plano' });
  return [...erros, ...pendenciasPlano(doc)];
}

export const tituloDaCopia = (titulo: string) =>
  `Cópia de ${titulo}`.slice(0, TITULO_PLANO_MAX);

/** Arquivos que o plano passa a usar e ainda não estavam nele (precisam ser conferidos no S3). */
export function materiaisNovos(
  doc: PlanoAulaDocumento,
  anterior?: PlanoAulaDocumento | null,
): Array<{ indice: number; chave: string }> {
  const ja = new Set(
    (anterior?.materiais ?? []).map((m) => m.arquivo).filter(Boolean),
  );
  return doc.materiais.flatMap((m, indice) =>
    m.arquivo && !ja.has(m.arquivo) ? [{ indice, chave: m.arquivo }] : [],
  );
}

/** Busca por texto no LIKE, sem curingas do usuário. */
export const termoDeBusca = (busca?: string) => {
  const termo = busca?.trim();
  return termo ? `%${termo.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
};

export const dataIso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  return typeof v === 'string' ? v : null;
};
