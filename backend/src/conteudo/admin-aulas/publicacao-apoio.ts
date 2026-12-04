import { EntityManager } from 'typeorm';
import { AulaQuiz } from '../aula-quiz/aula-quiz.entity';
import type {
  AulaDocumento,
  PerguntaQuiz,
} from '../aula-documento/aula-documento.contrato';
import type { ErroDocumento } from '../aula-documento/aula-documento.coletor';
import { S3Service } from '../s3/s3.service';
import { CONTENT_UPLOAD_TYPES } from '../s3/upload-policy';

/** Confere no S3 que cada arquivo citado existe e tem o tipo esperado. */
export async function conferirArquivos(
  s3: S3Service,
  doc: AulaDocumento,
): Promise<ErroDocumento[]> {
  const arquivos: { chave: string; caminho: string; video: boolean }[] = [];
  doc.etapas.forEach((etapa, i) =>
    etapa.blocos.forEach((bloco, j) => {
      const caminho = `etapas[${i}].blocos[${j}]`;
      if (
        (bloco.tipo === 'imagem' || bloco.tipo === 'video') &&
        bloco.arquivo
      ) {
        arquivos.push({
          chave: bloco.arquivo,
          caminho: `${caminho}.arquivo`,
          video: bloco.tipo === 'video',
        });
      }
      if (bloco.tipo === 'quadrinho') {
        bloco.paginas.forEach((p, k) => {
          if (p.arquivo)
            arquivos.push({
              chave: p.arquivo,
              caminho: `${caminho}.paginas[${k}].arquivo`,
              video: false,
            });
        });
      }
    }),
  );
  const erros: ErroDocumento[] = [];
  for (const arquivo of arquivos) {
    const head = await s3.headObject(arquivo.chave);
    const aceitos: readonly string[] = arquivo.video
      ? CONTENT_UPLOAD_TYPES.video
      : CONTENT_UPLOAD_TYPES.page;
    if (!head) {
      erros.push({
        caminho: arquivo.caminho,
        mensagem: 'Arquivo não encontrado. Envie de novo.',
      });
    } else if (!aceitos.includes(head.contentType)) {
      erros.push({
        caminho: arquivo.caminho,
        mensagem: 'Tipo de arquivo não permitido',
      });
    }
  }
  return erros;
}

/**
 * Grava o quiz publicado em `aula_quiz`. A `chave` mantém o id da linha quando a
 * pergunta só muda de texto; perguntas que saíram do documento são removidas.
 */
export async function sincronizarQuiz(
  manager: EntityManager,
  aulaId: number,
  quiz: PerguntaQuiz[],
): Promise<void> {
  const repo = manager.getRepository(AulaQuiz);
  const existentes = await repo.find({ where: { aula_id: aulaId } });
  const porChave = new Map(
    existentes.filter((q) => q.chave).map((q) => [q.chave, q]),
  );
  const mantidas = new Set<number>();
  for (const [i, pergunta] of quiz.entries()) {
    const dados = {
      aula_id: aulaId,
      chave: pergunta.id,
      text: pergunta.pergunta,
      options: pergunta.alternativas,
      correct_index: pergunta.correta,
      explicacao: pergunta.explicacao || null,
      order: i + 1,
    };
    const existente = porChave.get(pergunta.id);
    if (existente) {
      mantidas.add(existente.id);
      await repo.update({ id: existente.id }, dados);
    } else {
      await repo.insert(dados);
    }
  }
  const remover = existentes
    .filter((q) => !mantidas.has(q.id))
    .map((q) => q.id);
  if (remover.length) await repo.delete(remover);
}
