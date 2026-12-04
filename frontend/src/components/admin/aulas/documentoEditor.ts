import {
  AULA_DOCUMENTO_LIMITES as L,
  type AulaDocumento,
  type BlocoAula,
  type EtapaAula,
  type PapelEtapa,
  type PerguntaQuiz,
  type TipoBloco,
} from '@/lib/aulaDocumento/contrato';

/** Funções puras do editor: criar, mover e descrever partes do documento. Sem React. */

export const NOME_BLOCO: Record<TipoBloco, string> = {
  texto: 'Texto',
  objetivo: 'Objetivo',
  alerta: 'Sinal de alerta',
  pergunta: 'Pergunta para refletir',
  imagem: 'Imagem',
  quadrinho: 'Quadrinho',
  video: 'Vídeo',
  personagem: 'Fala do personagem',
};

export const NOME_PAPEL: Record<PapelEtapa, string> = {
  entenda: 'Entenda',
  situacao: 'Situação',
  como_agir: 'Como agir',
  reflita: 'Reflita',
  livre: 'Livre',
};

const TITULO_PAPEL: Record<PapelEtapa, string> = {
  entenda: 'Entenda o tema',
  situacao: 'Uma situação real',
  como_agir: 'Como agir',
  reflita: 'Peça apoio e reflita',
  livre: 'Nova etapa',
};

/** Todos os ids do documento: o validador exige que sejam únicos no documento inteiro. */
export function idsDoDocumento(doc: AulaDocumento): Set<string> {
  const ids = new Set<string>();
  for (const etapa of doc.etapas) {
    ids.add(etapa.id);
    for (const bloco of etapa.blocos) ids.add(bloco.id);
  }
  for (const pergunta of doc.quiz) ids.add(pergunta.id);
  return ids;
}

/** Id no formato aceito (`a-z0-9-`, até 32) e livre no documento. */
export function novoId(base: string, usados: ReadonlySet<string>): string {
  const limpo = base
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, L.id - 4) || 'item';
  if (!usados.has(limpo)) return limpo;
  for (let n = 2; ; n += 1) {
    const candidato = `${limpo}-${n}`;
    if (!usados.has(candidato)) return candidato;
  }
}

export function novoBloco(tipo: TipoBloco, id: string): BlocoAula {
  switch (tipo) {
    case 'texto':
    case 'objetivo':
    case 'alerta':
    case 'pergunta':
      return { id, tipo, texto: '' };
    case 'imagem':
      return { id, tipo, arquivo: null, alt: '', legenda: '' };
    case 'quadrinho':
      return { id, tipo, paginas: [] };
    case 'video':
      return { id, tipo, arquivo: null, duracao_s: 0, obrigatorio: true, legenda: '' };
    case 'personagem':
      return { id, tipo, expressao: 'open', fala: '' };
  }
}

export function novaEtapa(papel: PapelEtapa, usados: ReadonlySet<string>): EtapaAula {
  const id = novoId(papel === 'livre' ? 'etapa' : papel, usados);
  const blocoId = novoId(`${id}-texto`, new Set([...usados, id]));
  return { id, papel, rotulo: NOME_PAPEL[papel], titulo: TITULO_PAPEL[papel], blocos: [novoBloco('texto', blocoId)] };
}

export function novaPergunta(usados: ReadonlySet<string>): PerguntaQuiz {
  return { id: novoId('q', usados), pergunta: '', alternativas: ['', ''], correta: 0, explicacao: '' };
}

/** Cópia da lista com o item de `de` levado para `para` (fora do intervalo: mesma lista). */
export function mover<T>(lista: readonly T[], de: number, para: number): T[] {
  if (de === para || de < 0 || para < 0 || de >= lista.length || para >= lista.length) return [...lista];
  const copia = [...lista];
  const [item] = copia.splice(de, 1);
  copia.splice(para, 0, item);
  return copia;
}

export function trocar<T>(lista: readonly T[], indice: number, valor: T): T[] {
  return lista.map((item, i) => (i === indice ? valor : item));
}

export function remover<T>(lista: readonly T[], indice: number): T[] {
  return lista.filter((_, i) => i !== indice);
}

/** Remove a alternativa e mantém a resposta certa apontando para o mesmo texto (ou a primeira). */
export function removerAlternativa(pergunta: PerguntaQuiz, indice: number): PerguntaQuiz {
  const alternativas = remover(pergunta.alternativas, indice);
  let correta = pergunta.correta;
  if (indice === correta) correta = 0;
  else if (indice < correta) correta -= 1;
  return { ...pergunta, alternativas, correta };
}

const PASSO = /^(etapas|blocos|quiz|paginas|alternativas)\[(\d+)\]/;

/**
 * Caminho de erro do backend (`etapas[1].blocos[2].texto`) em texto para o editor:
 * "Etapa 2 · Situação · bloco 3 (Texto)".
 */
export function descreverCaminho(caminho: string, doc: AulaDocumento | null): string {
  const partes: string[] = [];
  let etapa: EtapaAula | undefined;
  for (const trecho of caminho.split('.')) {
    const passo = PASSO.exec(trecho);
    if (!passo) continue;
    const n = Number(passo[2]);
    if (passo[1] === 'etapas') {
      etapa = doc?.etapas[n];
      partes.push(`Etapa ${n + 1}${etapa?.rotulo ? ` · ${etapa.rotulo}` : ''}`);
    } else if (passo[1] === 'blocos') {
      const bloco = etapa?.blocos[n];
      partes.push(`bloco ${n + 1}${bloco ? ` (${NOME_BLOCO[bloco.tipo]})` : ''}`);
    } else if (passo[1] === 'quiz') partes.push(`Quiz · pergunta ${n + 1}`);
    else if (passo[1] === 'paginas') partes.push(`página ${n + 1}`);
    else partes.push(`alternativa ${n + 1}`);
  }
  return partes.join(' · ') || 'Aula';
}

/** Índice da etapa citada no caminho, para levar o editor até ela. */
export function etapaDoCaminho(caminho: string): number | null {
  const passo = /^etapas\[(\d+)\]/.exec(caminho);
  return passo ? Number(passo[1]) : null;
}

/** Tamanho do documento como o backend mede (JSON em UTF-8). */
export function bytesDoDocumento(doc: AulaDocumento): number {
  return new TextEncoder().encode(JSON.stringify(doc)).length;
}

export const LIMITES = L;
