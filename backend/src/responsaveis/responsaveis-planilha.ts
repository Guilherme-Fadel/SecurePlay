import type { EventEmitter2 } from '@nestjs/event-emitter';
import { EntityManager } from 'typeorm';
import type { LinhaPlanilha } from '../turma/importacao-alunos';
import { ResponsavelAluno } from './responsavel-aluno.entity';
import {
  mascararEmail,
  normalizarEmail,
  novoResponsavel,
} from './responsaveis-regras';

/** Emitido pela importação por planilha depois do commit, com os ids criados. */
export const EVENTO_RESPONSAVEIS_CADASTRADOS = 'responsaveis.cadastrados';
export interface ResponsaveisCadastrados {
  ids: number[];
}

/**
 * Coluna `email_responsavel` da importação de alunos: validação da célula, prévia
 * mascarada e criação dos responsáveis (pendentes) na mesma transação das contas.
 */
export function validarEmailResponsavel(
  bruto: string,
  motivos: string[],
): string | null {
  const valor = bruto.trim();
  if (!valor) return null;
  const email = normalizarEmail(valor);
  if (!email) motivos.push('E-mail do responsável inválido.');
  return email;
}

/** Prévia devolvida à gestão: o e-mail do responsável vai mascarado. */
export function mascararLinhas(linhas: LinhaPlanilha[]): LinhaPlanilha[] {
  return linhas.map((linha) =>
    linha.email_responsavel
      ? { ...linha, email_responsavel: mascararEmail(linha.email_responsavel) }
      : linha,
  );
}

/** Um responsável pendente por conta criada com e-mail; devolve os ids. */
export async function criarResponsaveisDaPlanilha(
  manager: EntityManager,
  dados: {
    atorId: number;
    empresaId: number;
    emails: Array<string | null>;
    alunoIds: number[];
  },
): Promise<number[]> {
  const linhas = dados.alunoIds.flatMap((alunoId, indice) => {
    const email = dados.emails[indice];
    return email
      ? [
          novoResponsavel({
            alunoId,
            empresaId: dados.empresaId,
            email,
            criadoPor: dados.atorId,
          }),
        ]
      : [];
  });
  if (!linhas.length) return [];
  const repo = manager.getRepository(ResponsavelAluno);
  const salvos = await repo.save(
    linhas.map((linha) => repo.create(linha)),
    { chunk: 50 },
  );
  return salvos.map((linha) => linha.id);
}

/** Depois do commit: as confirmações saem dentro da cota diária; o resto fica na fila. */
export function avisarResponsaveisCadastrados(
  events: EventEmitter2 | undefined,
  ids: number[],
): void {
  if (!ids.length) return;
  const evento: ResponsaveisCadastrados = { ids };
  events?.emit(EVENTO_RESPONSAVEIS_CADASTRADOS, evento);
}
