import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { dataHora, textoDaCelula, textoSeguro } from './pdf-texto';

export { formatoDeExportacao, type FormatoExportacao } from './pdf-texto';

/**
 * PDF para imprimir as mesmas linhas que vão no CSV: A4 (deitado quando há
 * muitas colunas), marca SecurePlay, título e contexto no topo, tabela com o
 * cabeçalho repetido em cada página e "Página X de Y" no rodapé. Fonte da
 * marca (Bricolage Grotesque, OFL) embutida só com os caracteres usados.
 */

export interface TabelaPdf {
  titulo: string;
  /** Linhas curtas abaixo do título: escola, turma, período, filtros. */
  contexto?: string[];
  cabecalho: string[];
  linhas: unknown[][];
}

/** Um PDF com milhares de páginas não serve para imprimir: acima disso, o CSV. */
export const LIMITE_LINHAS_PDF = 2000;

// No Docker o build sai em dist/ (asset em dist/common/pdf); com a pasta scripts
// junto, o JS vai para dist/src/ e o asset continua em dist/common/pdf.
const RECURSOS =
  [
    join(__dirname, 'recursos'),
    join(__dirname, '..', '..', '..', 'common', 'pdf', 'recursos'),
    join(process.cwd(), 'src', 'common', 'pdf', 'recursos'),
  ].find((pasta) => existsSync(pasta)) ?? join(__dirname, 'recursos');
const FONTE = join(RECURSOS, 'bricolage-grotesque-latin-400-normal.woff');
const FONTE_NEGRITO = join(
  RECURSOS,
  'bricolage-grotesque-latin-700-normal.woff',
);
const MARCA = join(RECURSOS, 'secureplay-horizontal-blue.png');

const COR = {
  azul: '#2662E7',
  tinta: '#0E0E11',
  apoio: '#5A534A',
  areia: '#E4D6BD',
  listra: '#FBF5EA',
  branco: '#FFFFFF',
};
const MARGEM = 36;
const RODAPE = 22;
const PADDING_X = 5;
const PADDING_Y = 4;

function tamanhoDaFonte(colunas: number) {
  if (colunas <= 8) return 8.5;
  if (colunas <= 14) return 7.5;
  return 6.5;
}

const MINIMO_COLUNA = 26;
const soma = (valores: number[]) => valores.reduce((a, b) => a + b, 0);

/** Largura da maior palavra: abaixo dela a coluna quebraria palavras no meio. */
function maiorPalavra(doc: PDFKit.PDFDocument, texto: string) {
  return Math.max(0, ...texto.split(/\s+/).map((p) => doc.widthOfString(p)));
}

/** Largura natural (tudo numa linha) e piso (maior palavra) de cada coluna, pela amostra. */
function medidas(
  doc: PDFKit.PDFDocument,
  { cabecalho, linhas, util, fonte }: MedidaDaGrade,
) {
  const maximo = util * 0.4;
  const amostra = linhas.slice(0, 300);
  return cabecalho.map((titulo, i) => {
    doc.font('negrito').fontSize(fonte);
    let natural = maiorPalavra(doc, titulo);
    let piso = natural;
    doc.font('regular').fontSize(fonte);
    for (const linha of amostra) {
      natural = Math.max(natural, doc.widthOfString(linha[i] ?? ''));
      piso = Math.max(piso, maiorPalavra(doc, linha[i] ?? ''));
    }
    const borda = PADDING_X * 2 + 1;
    const n = Math.min(maximo, Math.max(MINIMO_COLUNA, natural + borda));
    return {
      natural: n,
      piso: Math.min(n, Math.min(maximo * 0.5, piso) + borda),
    };
  });
}

interface MedidaDaGrade {
  cabecalho: string[];
  linhas: string[][];
  util: number;
  fonte: number;
}

/**
 * Larguras pelo conteúdo: se tudo cabe, sobra dividida na proporção; se não,
 * cada coluna fica com pelo menos a maior palavra e o resto do espaço vai para
 * as colunas de texto longo (que quebram em linhas).
 */
function larguras(doc: PDFKit.PDFDocument, grade: MedidaDaGrade): number[] {
  const { util } = grade;
  const cols = medidas(doc, grade);
  const naturais = cols.map((c) => c.natural);
  const pisos = cols.map((c) => c.piso);
  const totalNatural = soma(naturais);
  if (totalNatural <= util)
    return naturais.map((l) => (l * util) / totalNatural);
  const totalPiso = soma(pisos);
  if (totalPiso >= util) return pisos.map((l) => (l * util) / totalPiso);
  const fator = (util - totalPiso) / (totalNatural - totalPiso);
  return cols.map((c) => c.piso + (c.natural - c.piso) * fator);
}

interface Grade {
  cabecalho: string[];
  linhas: string[][];
  larguras: number[];
  numericas: boolean[];
  fonte: number;
  util: number;
}

function criarDocumento(tabela: TabelaPdf) {
  const doc = new PDFDocument({
    size: 'A4',
    layout: tabela.cabecalho.length > 6 ? 'landscape' : 'portrait',
    margins: {
      top: MARGEM,
      left: MARGEM,
      right: MARGEM,
      bottom: MARGEM + RODAPE,
    },
    bufferPages: true,
    info: {
      Title: textoSeguro(tabela.titulo),
      Author: 'SecurePlay',
      Creator: 'SecurePlay',
    },
  });
  doc.registerFont('regular', FONTE);
  doc.registerFont('negrito', FONTE_NEGRITO);
  const partes: Buffer[] = [];
  const pronto = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (parte: Buffer) => partes.push(parte));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });
  return { doc, pronto };
}

/** Marca, data de geração, título e contexto (só na primeira página). */
function desenharTopo(doc: PDFKit.PDFDocument, tabela: TabelaPdf, agora: Date) {
  const util = doc.page.width - MARGEM * 2;
  const total = tabela.linhas.length;
  doc.image(MARCA, MARGEM, MARGEM, { height: 20 });
  doc
    .font('regular')
    .fontSize(8)
    .fillColor(COR.apoio)
    .text(
      `Gerado em ${dataHora(agora)} (horário de Brasília)`,
      MARGEM,
      MARGEM + 6,
      { width: util, align: 'right' },
    );
  doc
    .font('negrito')
    .fontSize(16)
    .fillColor(COR.tinta)
    .text(textoSeguro(tabela.titulo), MARGEM, MARGEM + 36, { width: util });
  const contexto = [
    ...(tabela.contexto ?? []),
    `${total.toLocaleString('pt-BR')} ${total === 1 ? 'registro' : 'registros'}`,
    ...(total > LIMITE_LINHAS_PDF
      ? [
          `O PDF traz os primeiros ${LIMITE_LINHAS_PDF.toLocaleString('pt-BR')}. Para a lista completa, exporte em CSV.`,
        ]
      : []),
  ];
  doc.moveDown(0.2).font('regular').fontSize(9).fillColor(COR.apoio);
  for (const linha of contexto) doc.text(textoSeguro(linha), { width: util });
  doc.moveDown(0.6);
}

function alturaDaLinha(
  doc: PDFKit.PDFDocument,
  grade: Grade,
  valores: string[],
  negrito: boolean,
) {
  doc.font(negrito ? 'negrito' : 'regular').fontSize(grade.fonte);
  const alturas = valores.map((v, i) =>
    doc.heightOfString(v, {
      width: grade.larguras[i] - PADDING_X * 2,
      lineGap: 1,
    }),
  );
  return Math.max(...alturas) + PADDING_Y * 2;
}

type TipoDeLinha = 'cabecalho' | 'par' | 'impar';

function desenharLinha(
  doc: PDFKit.PDFDocument,
  grade: Grade,
  linha: { valores: string[]; y: number; altura: number; tipo: TipoDeLinha },
) {
  const { valores, y, altura, tipo } = linha;
  const cabecalho = tipo === 'cabecalho';
  if (cabecalho) doc.rect(MARGEM, y, grade.util, altura).fill(COR.azul);
  else {
    if (tipo === 'impar')
      doc.rect(MARGEM, y, grade.util, altura).fill(COR.listra);
    doc
      .moveTo(MARGEM, y + altura)
      .lineTo(MARGEM + grade.util, y + altura)
      .lineWidth(0.5)
      .strokeColor(COR.areia)
      .stroke();
  }
  doc
    .font(cabecalho ? 'negrito' : 'regular')
    .fontSize(grade.fonte)
    .fillColor(cabecalho ? COR.branco : COR.tinta);
  let x = MARGEM;
  valores.forEach((valor, i) => {
    doc.text(valor, x + PADDING_X, y + PADDING_Y, {
      width: grade.larguras[i] - PADDING_X * 2,
      align: grade.numericas[i] ? 'right' : 'left',
      lineGap: 1,
    });
    x += grade.larguras[i];
  });
}

/** Tabela com o cabeçalho repetido no topo de cada página nova. */
function desenharTabela(doc: PDFKit.PDFDocument, grade: Grade) {
  const fundo = doc.page.height - MARGEM - RODAPE;
  const alturaCabecalho = alturaDaLinha(doc, grade, grade.cabecalho, true);
  const cabecalhoEm = (y: number) =>
    desenharLinha(doc, grade, {
      valores: grade.cabecalho,
      y,
      altura: alturaCabecalho,
      tipo: 'cabecalho',
    });
  let y = doc.y;
  cabecalhoEm(y);
  y += alturaCabecalho;
  if (!grade.linhas.length)
    doc
      .font('regular')
      .fontSize(9)
      .fillColor(COR.apoio)
      .text('Nenhum registro para os filtros escolhidos.', MARGEM, y + 10, {
        width: grade.util,
      });
  grade.linhas.forEach((valores, indice) => {
    const altura = alturaDaLinha(doc, grade, valores, false);
    if (y + altura > fundo) {
      doc.addPage();
      y = MARGEM;
      cabecalhoEm(y);
      y += alturaCabecalho;
    }
    desenharLinha(doc, grade, {
      valores,
      y,
      altura,
      tipo: indice % 2 ? 'impar' : 'par',
    });
    y += altura;
  });
}

/** Rodapé em todas as páginas (margem inferior zerada para não abrir página nova). */
function desenharRodapes(doc: PDFKit.PDFDocument, titulo: string) {
  const util = doc.page.width - MARGEM * 2;
  const paginas = doc.bufferedPageRange();
  for (let i = 0; i < paginas.count; i += 1) {
    doc.switchToPage(paginas.start + i);
    const margemAntiga = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGEM - 10;
    doc
      .moveTo(MARGEM, y - 6)
      .lineTo(MARGEM + util, y - 6)
      .lineWidth(0.5)
      .strokeColor(COR.areia)
      .stroke();
    doc.font('regular').fontSize(7.5).fillColor(COR.apoio);
    doc.text(`SecurePlay · ${textoSeguro(titulo)}`, MARGEM, y, {
      width: util / 2,
      lineBreak: false,
    });
    doc.text(`Página ${i + 1} de ${paginas.count}`, MARGEM + util / 2, y, {
      width: util / 2,
      align: 'right',
      lineBreak: false,
    });
    doc.page.margins.bottom = margemAntiga;
  }
}

function montarGrade(doc: PDFKit.PDFDocument, tabela: TabelaPdf): Grade {
  const util = doc.page.width - MARGEM * 2;
  const cabecalho = tabela.cabecalho.map((c) => textoSeguro(c));
  const fonte = tamanhoDaFonte(cabecalho.length);
  const linhas = tabela.linhas
    .slice(0, LIMITE_LINHAS_PDF)
    .map((linha) => cabecalho.map((_, i) => textoDaCelula(linha[i])));
  const vazio = (v: unknown) => v === null || v === undefined || v === '';
  const numericas = cabecalho.map(
    (_, i) =>
      tabela.linhas.length > 0 &&
      tabela.linhas.every((l) => typeof l[i] === 'number' || vazio(l[i])),
  );
  return {
    cabecalho,
    linhas,
    numericas,
    fonte,
    util,
    larguras: larguras(doc, { cabecalho, linhas, util, fonte }),
  };
}

export function pdfDeTabela(
  tabela: TabelaPdf,
  agora = new Date(),
): Promise<Buffer> {
  const { doc, pronto } = criarDocumento(tabela);
  desenharTopo(doc, tabela, agora);
  desenharTabela(doc, montarGrade(doc, tabela));
  desenharRodapes(doc, tabela.titulo);
  doc.end();
  return pronto;
}
