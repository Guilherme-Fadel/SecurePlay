import { DataSource, EntityManager } from 'typeorm';
import {
  converterAulaLegada,
  type AulaLegada,
  type QuizLegado,
} from '../aula-documento/aula-documento.legado';
import { validarDocumento } from '../aula-documento/aula-documento.validador';
import { pendenciasPublicacao } from '../aula-documento/aula-documento.publicacao';
import type { AulaDocumento } from '../aula-documento/aula-documento.contrato';
import type { ErroDocumento } from '../aula-documento/aula-documento.coletor';

/**
 * Migração das aulas antigas para o formato em blocos (ADR 0004, fase 4).
 * - Aula completa: vira versão 1 publicada, no mesmo estado de visibilidade (`active` não muda).
 * - Aula com mídia faltando (vídeo externo, quadrinho sem páginas): fica com rascunho e
 *   pendências; para o aluno ela segue sem conteúdo, como já estava no player antigo.
 * - Documento que não passa no validador: a aula não é tocada e aparece no relatório.
 * Só mexe em aulas `legado`, então rodar de novo não duplica nada.
 */

export type DestinoMigracao = 'publicar' | 'rascunho' | 'recusada';

export interface PlanoAula {
  aulaId: number;
  titulo: string;
  tipo: string;
  destino: DestinoMigracao;
  etapas: number;
  perguntas: number;
  avisos: string[];
  pendencias: ErroDocumento[];
  erros: ErroDocumento[];
  documento: AulaDocumento | null;
  chavesQuiz: { id: number; chave: string }[];
}

interface LinhaAula {
  id: number;
  title: string;
  type: AulaLegada['type'];
  content_url: string | null;
  pages: unknown;
  duration: number | null;
}

const json = (valor: unknown): unknown => {
  if (typeof valor !== 'string') return valor;
  try {
    return JSON.parse(valor) as unknown;
  } catch {
    return null;
  }
};

async function planejarAula(
  manager: EntityManager,
  aula: LinhaAula,
): Promise<PlanoAula> {
  const linhas: QuizLegado[] = await manager.query(
    'SELECT `id`, `text`, `options`, `correct_index`, `explicacao`, `chave`, `order` FROM `aula_quiz` WHERE `aula_id` = ?',
    [aula.id],
  );
  const quiz = linhas.map((q) => ({ ...q, options: json(q.options) }));
  const conversao = converterAulaLegada(
    { ...aula, pages: json(aula.pages) },
    quiz,
  );
  const validacao = validarDocumento(conversao.documento, { aulaId: aula.id });
  const base = {
    aulaId: aula.id,
    titulo: aula.title,
    tipo: aula.type,
    etapas: conversao.documento.etapas.length,
    perguntas: conversao.documento.quiz.length,
    avisos: conversao.avisos,
    chavesQuiz: conversao.chavesQuiz,
  };
  if (!validacao.ok) {
    return {
      ...base,
      destino: 'recusada',
      pendencias: [],
      erros: validacao.erros,
      documento: null,
    };
  }
  const pendencias = pendenciasPublicacao(validacao.documento);
  return {
    ...base,
    destino: pendencias.length ? 'rascunho' : 'publicar',
    pendencias,
    erros: [],
    documento: validacao.documento,
  };
}

/** Lê as aulas antigas e diz o que acontecerá com cada uma. Não grava nada. */
export async function planejarMigracao(
  dataSource: DataSource,
): Promise<PlanoAula[]> {
  const aulas: LinhaAula[] = await dataSource.query(
    "SELECT `id`, `title`, `type`, `content_url`, `pages`, `duration` FROM `aula` WHERE `formato_conteudo` = 'legado' ORDER BY `modulo_id`, `order`, `id`",
  );
  const planos: PlanoAula[] = [];
  for (const aula of aulas) {
    planos.push(await planejarAula(dataSource.manager, aula));
  }
  return planos;
}

async function aplicarAula(manager: EntityManager, plano: PlanoAula) {
  if (!plano.documento) return false;
  const [atual] = await manager.query<{ formato_conteudo: string }[]>(
    'SELECT `formato_conteudo` FROM `aula` WHERE `id` = ? FOR UPDATE',
    [plano.aulaId],
  );
  if (atual?.formato_conteudo !== 'legado') return false;
  for (const { id, chave } of plano.chavesQuiz) {
    await manager.query('UPDATE `aula_quiz` SET `chave` = ? WHERE `id` = ?', [
      chave,
      id,
    ]);
  }
  const publicar = plano.destino === 'publicar';
  const inserida = await manager.query<{ insertId: number }>(
    'INSERT INTO `aula_versao` (`aula_id`, `numero`, `status`, `conteudo`, `revisao`, `publicado_em`) VALUES (?, ?, ?, ?, 1, ?)',
    [
      plano.aulaId,
      publicar ? 1 : null,
      publicar ? 'publicada' : 'rascunho',
      JSON.stringify(plano.documento),
      publicar ? new Date() : null,
    ],
  );
  await manager.query(
    "UPDATE `aula` SET `formato_conteudo` = 'blocos', `versao_publicada_id` = ? WHERE `id` = ?",
    [publicar ? inserida.insertId : null, plano.aulaId],
  );
  return true;
}

/** Grava o plano, uma transação por aula. Devolve quantas aulas foram migradas. */
export async function aplicarMigracao(
  dataSource: DataSource,
  planos: PlanoAula[],
): Promise<number> {
  let migradas = 0;
  for (const plano of planos) {
    if (plano.destino === 'recusada') continue;
    const feita = await dataSource.transaction((manager) =>
      aplicarAula(manager, plano),
    );
    if (feita) migradas += 1;
  }
  return migradas;
}
