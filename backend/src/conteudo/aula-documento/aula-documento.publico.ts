import {
  AULA_DOCUMENTO_SCHEMA,
  type AulaDocumento,
  type AulaDocumentoPublico,
  type BlocoAula,
  type BlocoAulaPublico,
  type ChaveArquivo,
  type UrlArquivo,
} from './aula-documento.contrato';

/** Gera a URL assinada de uma chave S3. Falha vira `null` (o player mostra "indisponível"). */
export type ResolverArquivo = (chave: string) => Promise<string>;

async function url(
  chave: ChaveArquivo,
  resolver: ResolverArquivo,
): Promise<UrlArquivo> {
  if (!chave) return null;
  try {
    return await resolver(chave);
  } catch {
    return null;
  }
}

async function blocoPublico(
  bloco: BlocoAula,
  resolver: ResolverArquivo,
): Promise<BlocoAulaPublico> {
  switch (bloco.tipo) {
    case 'imagem':
      return {
        id: bloco.id,
        tipo: 'imagem',
        url: await url(bloco.arquivo, resolver),
        alt: bloco.alt,
        legenda: bloco.legenda,
      };
    case 'quadrinho':
      return {
        id: bloco.id,
        tipo: 'quadrinho',
        paginas: await Promise.all(
          bloco.paginas.map(async (p) => ({
            url: await url(p.arquivo, resolver),
            alt: p.alt,
          })),
        ),
      };
    case 'video':
      return {
        id: bloco.id,
        tipo: 'video',
        url: await url(bloco.arquivo, resolver),
        duracao_s: bloco.duracao_s,
        obrigatorio: bloco.obrigatorio,
        legenda: bloco.legenda,
      };
    case 'texto':
    case 'objetivo':
    case 'alerta':
    case 'pergunta':
      return { id: bloco.id, tipo: bloco.tipo, texto: bloco.texto };
    case 'personagem':
      return {
        id: bloco.id,
        tipo: 'personagem',
        expressao: bloco.expressao,
        fala: bloco.fala,
      };
  }
}

/**
 * Visão do aluno de um documento publicado: troca chaves S3 por URLs assinadas e
 * deixa o quiz de fora (a resposta certa e a explicação só saem na correção).
 * Monta objetos novos campo a campo, então nada além do contrato vaza.
 */
export async function documentoParaAluno(
  doc: AulaDocumento,
  resolver: ResolverArquivo,
): Promise<AulaDocumentoPublico> {
  return {
    schema: AULA_DOCUMENTO_SCHEMA,
    etapas: await Promise.all(
      doc.etapas.map(async (etapa) => ({
        id: etapa.id,
        papel: etapa.papel,
        rotulo: etapa.rotulo,
        titulo: etapa.titulo,
        blocos: await Promise.all(
          etapa.blocos.map((b) => blocoPublico(b, resolver)),
        ),
      })),
    ),
  };
}
