/**
 * Leitor da marcação mínima do bloco de texto das aulas.
 *
 * Aceita só: parágrafos separados por linha em branco, linhas que começam com "- "
 * (lista), `**negrito**` e `*itálico*`. O resultado é uma árvore de trechos de texto
 * puro; quem renderiza (TextoRico.tsx) só cria <p>, <ul>, <li>, <strong> e <em> com
 * esses trechos como filhos de texto. Nenhum caminho daqui gera HTML, atributos ou
 * links, então texto como "<script>" aparece literalmente, escapado pelo React.
 */

export interface TrechoTexto {
  texto: string;
  negrito: boolean;
  italico: boolean;
}

export type BlocoTextoRico =
  | { tipo: 'paragrafo'; trechos: TrechoTexto[] }
  | { tipo: 'lista'; itens: TrechoTexto[][] };

const ITEM_LISTA = /^\s*-\s+/;
/** `**...**` ou `*...*` numa mesma linha, sem asterisco dentro. */
const MARCA = /(\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*)/g;

export function lerTrechos(linha: string): TrechoTexto[] {
  const trechos: TrechoTexto[] = [];
  for (const parte of linha.split(MARCA)) {
    if (!parte) continue;
    if (parte.length > 4 && parte.startsWith('**') && parte.endsWith('**')) {
      trechos.push({ texto: parte.slice(2, -2), negrito: true, italico: false });
    } else if (parte.length > 2 && parte.startsWith('*') && parte.endsWith('*') && !parte.startsWith('**')) {
      trechos.push({ texto: parte.slice(1, -1), negrito: false, italico: true });
    } else {
      trechos.push({ texto: parte, negrito: false, italico: false });
    }
  }
  return trechos;
}

export function lerTextoRico(texto: string | null | undefined): BlocoTextoRico[] {
  if (typeof texto !== 'string') return [];
  const blocos: BlocoTextoRico[] = [];
  const grupos = texto.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/);
  for (const grupo of grupos) {
    let paragrafo: string[] = [];
    let lista: TrechoTexto[][] = [];
    const fecharParagrafo = () => {
      const junto = paragrafo.join(' ').trim();
      if (junto) blocos.push({ tipo: 'paragrafo', trechos: lerTrechos(junto) });
      paragrafo = [];
    };
    const fecharLista = () => {
      if (lista.length) blocos.push({ tipo: 'lista', itens: lista });
      lista = [];
    };
    for (const linha of grupo.split('\n')) {
      if (ITEM_LISTA.test(linha)) {
        fecharParagrafo();
        const item = linha.replace(ITEM_LISTA, '').trim();
        if (item) lista.push(lerTrechos(item));
      } else if (linha.trim()) {
        fecharLista();
        paragrafo.push(linha.trim());
      }
    }
    fecharParagrafo();
    fecharLista();
  }
  return blocos;
}
