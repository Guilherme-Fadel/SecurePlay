/**
 * Leitura em voz alta (P10) com a Web Speech API do próprio navegador: grátis,
 * sem serviço externo e sem enviar o texto para fora. Lê frase por frase (uma
 * fala curta por vez evita o corte das vozes longas do Chrome) e destaca a frase
 * com a CSS Custom Highlight API, que pinta um Range sem tocar no DOM: nada de
 * innerHTML nem de elementos novos no texto da aula.
 *
 * Quem marca o que ler é a tela: `data-ouvir` num elemento (o texto dele, ou um
 * item por <p>/<li> de dentro) ou numa imagem (o `alt`); `data-ouvir-antes` é dito
 * antes do trecho, sem destaque (ex.: "Alternativa A."); `data-ouvir-texto` troca
 * o que é dito quando o visível não soa bem (ex.: "3 / 10" vira "3 de 10"), sem destaque.
 */

export interface Frase {
  inicio: number;
  fim: number;
  texto: string;
}

export interface TrechoLeitura {
  /** O que a voz diz. */
  fala: string;
  /** Onde destacar (opcional): elemento e posição dentro do textContent dele. */
  elemento?: Element | null;
  inicio?: number;
  fim?: number;
}

/** Frases curtas o bastante para uma fala só; as longas quebram em vírgula ou ponto e vírgula. */
const LIMITE_FRASE = 220;

type Segmentador = { segment(texto: string): Iterable<{ segment: string; index: number }> };

function segmentosDeFrase(texto: string): Array<{ segment: string; index: number }> {
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale: string, opcoes: { granularity: 'sentence' }) => Segmentador }).Segmenter;
  if (Segmenter) return [...new Segmenter('pt-BR', { granularity: 'sentence' }).segment(texto)];
  const partes: Array<{ segment: string; index: number }> = [];
  const regra = /[^.!?…]+(?:[.!?…]+["'”»)\]]*|$)\s*/g;
  let achado: RegExpExecArray | null;
  while ((achado = regra.exec(texto)) && achado[0]) partes.push({ segment: achado[0], index: achado.index });
  return partes;
}

function quebrarLonga(frase: Frase): Frase[] {
  if (frase.texto.length <= LIMITE_FRASE) return [frase];
  const partes: Frase[] = [];
  const regra = /[^,;:]+[,;:]?\s*/g;
  let achado: RegExpExecArray | null;
  while ((achado = regra.exec(frase.texto)) && achado[0]) {
    const inicio = frase.inicio + achado.index;
    const fim = inicio + achado[0].length;
    const ultima = partes[partes.length - 1];
    if (ultima && fim - ultima.inicio <= LIMITE_FRASE) ultima.fim = fim;
    else partes.push({ inicio, fim, texto: '' });
  }
  return partes;
}

/** Divide o texto em frases com a posição de cada uma (sem espaços nas pontas). */
export function dividirFrases(texto: string): Frase[] {
  const frases: Frase[] = [];
  for (const { segment, index } of segmentosDeFrase(texto)) {
    const antes = segment.length - segment.trimStart().length;
    const limpa = segment.trim();
    if (!limpa) continue;
    const base: Frase = { inicio: index + antes, fim: index + antes + limpa.length, texto: limpa };
    for (const parte of quebrarLonga(base)) {
      const pedaco = texto.slice(parte.inicio, parte.fim);
      const recuo = pedaco.length - pedaco.trimEnd().length;
      const fim = parte.fim - recuo;
      if (fim > parte.inicio) frases.push({ inicio: parte.inicio, fim, texto: texto.slice(parte.inicio, fim) });
    }
  }
  return frases;
}

/** Junta o "antes" à primeira frase de cada unidade, sem destacá-lo. */
export function trechosDoTexto(texto: string, elemento: Element | null, antes?: string | null): TrechoLeitura[] {
  const frases = dividirFrases(texto);
  const prefixo = antes?.trim();
  return frases.map((frase, i) => ({
    fala: i === 0 && prefixo ? `${prefixo} ${frase.texto}` : frase.texto,
    elemento,
    inicio: frase.inicio,
    fim: frase.fim,
  }));
}

/** Lê os elementos marcados com `data-ouvir` dentro de `raiz`, na ordem do documento. */
export function coletarTrechos(raiz: Element): TrechoLeitura[] {
  const trechos: TrechoLeitura[] = [];
  const marcados = raiz.matches('[data-ouvir]') ? [raiz, ...raiz.querySelectorAll('[data-ouvir]')] : [...raiz.querySelectorAll('[data-ouvir]')];
  for (const marcado of marcados) {
    if (marcado.closest('[aria-hidden="true"]')) continue;
    const antes = marcado.getAttribute('data-ouvir-antes');
    const falado = marcado.getAttribute('data-ouvir-texto');
    if (falado?.trim()) {
      trechos.push(...trechosDoTexto(falado, null, antes));
      continue;
    }
    if (marcado instanceof HTMLImageElement) {
      const alt = marcado.alt.trim();
      if (alt) trechos.push(...trechosDoTexto(alt, null, antes));
      continue;
    }
    const unidades = [...marcado.querySelectorAll('p, li')];
    const lista = unidades.length ? unidades : [marcado];
    lista.forEach((unidade, i) => trechos.push(...trechosDoTexto(unidade.textContent ?? '', unidade, i === 0 ? antes : null)));
  }
  return trechos;
}

/** Range do trecho [inicio, fim) do textContent de `elemento`, percorrendo os nós de texto. */
export function intervaloNoElemento(elemento: Element, inicio: number, fim: number): Range | null {
  const doc = elemento.ownerDocument;
  const caminhante = doc.createTreeWalker(elemento, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  let andado = 0;
  let comecou = false;
  for (let no = caminhante.nextNode(); no; no = caminhante.nextNode()) {
    const tamanho = no.nodeValue?.length ?? 0;
    if (!comecou && inicio <= andado + tamanho) {
      range.setStart(no, Math.max(0, inicio - andado));
      comecou = true;
    }
    if (comecou && fim <= andado + tamanho) {
      range.setEnd(no, Math.max(0, fim - andado));
      return range;
    }
    andado += tamanho;
  }
  return null;
}

/** Voz em português do Brasil quando houver; senão outra em português; senão a padrão. */
export function escolherVoz<V extends { lang: string; localService?: boolean; default?: boolean }>(vozes: readonly V[]): V | null {
  const lang = (voz: V) => voz.lang.replace('_', '-').toLowerCase();
  const br = vozes.filter((voz) => lang(voz) === 'pt-br');
  if (br.length) return br.find((voz) => voz.localService) ?? br[0];
  return vozes.find((voz) => lang(voz).startsWith('pt')) ?? null;
}

interface FalaBase {
  lang: string;
  rate: number;
  voice: unknown;
  onend: ((evento: unknown) => void) | null;
  onerror: ((evento: { error?: string }) => void) | null;
}

export interface AmbienteVoz {
  synth: { speak(fala: FalaBase): void; cancel(): void; getVoices(): Array<{ lang: string; localService?: boolean }> };
  criarFala: (texto: string) => FalaBase;
  destacar?: (trecho: TrechoLeitura | null) => void;
}

export interface Leitor {
  /** Id do botão que está lendo (ou null). */
  ativo(): string | null;
  falar(id: string, trechos: TrechoLeitura[]): void;
  parar(): void;
  assinar(ouvinte: () => void): () => void;
}

/** Controle único da leitura: só um botão fala por vez; parar invalida as falas pendentes. */
export function criarLeitor(ambiente: AmbienteVoz): Leitor {
  let ativo: string | null = null;
  let geracao = 0;
  const ouvintes = new Set<() => void>();
  const avisar = () => ouvintes.forEach((ouvinte) => ouvinte());

  const encerrar = () => {
    ambiente.destacar?.(null);
    if (ativo !== null) {
      ativo = null;
      avisar();
    }
  };

  const parar = () => {
    geracao += 1;
    try { ambiente.synth.cancel(); } catch { /* navegador sem fala ativa */ }
    encerrar();
  };

  const falar = (id: string, trechos: TrechoLeitura[]) => {
    parar();
    if (!trechos.length) return;
    const minha = geracao;
    ativo = id;
    avisar();
    const voz = escolherVoz(ambiente.synth.getVoices());
    let indice = 0;
    const proxima = () => {
      if (minha !== geracao) return;
      const trecho = trechos[indice];
      if (!trecho) { encerrar(); return; }
      const fala = ambiente.criarFala(trecho.fala);
      fala.lang = 'pt-BR';
      fala.rate = 0.95;
      if (voz) fala.voice = voz;
      fala.onend = () => {
        if (minha !== geracao) return;
        indice += 1;
        proxima();
      };
      fala.onerror = (evento) => {
        if (minha !== geracao) return;
        // "interrupted"/"canceled" vêm do próprio parar(); outro erro encerra a leitura.
        if (evento?.error === 'interrupted' || evento?.error === 'canceled') return;
        geracao += 1;
        encerrar();
      };
      ambiente.destacar?.(trecho);
      ambiente.synth.speak(fala);
    };
    proxima();
  };

  return {
    ativo: () => ativo,
    falar,
    parar,
    assinar(ouvinte) {
      ouvintes.add(ouvinte);
      return () => { ouvintes.delete(ouvinte); };
    },
  };
}

const NOME_DESTAQUE = 'sp-leitura';

type RegistroDestaques = { set(nome: string, valor: unknown): void; delete(nome: string): void };

function destacarNoDocumento(trecho: TrechoLeitura | null) {
  const registro = (globalThis.CSS as unknown as { highlights?: RegistroDestaques } | undefined)?.highlights;
  const Destaque = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!registro || !Destaque) return;
  if (!trecho?.elemento || trecho.inicio === undefined || trecho.fim === undefined || !trecho.elemento.isConnected) {
    registro.delete(NOME_DESTAQUE);
    return;
  }
  const range = intervaloNoElemento(trecho.elemento, trecho.inicio, trecho.fim);
  if (range) registro.set(NOME_DESTAQUE, new Destaque(range));
  else registro.delete(NOME_DESTAQUE);
}

export function leituraSuportada(): boolean {
  return typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && typeof window.SpeechSynthesisUtterance === 'function';
}

let leitorDoNavegador: Leitor | null = null;

/** Leitor do navegador (criado na primeira vez; null se não houver Web Speech API). */
export function leitorGlobal(): Leitor | null {
  if (!leituraSuportada()) return null;
  if (!leitorDoNavegador) {
    // Algumas vozes chegam depois do primeiro getVoices(); pedir cedo ajuda o Chrome a carregá-las.
    window.speechSynthesis.getVoices();
    leitorDoNavegador = criarLeitor({
      synth: window.speechSynthesis as unknown as AmbienteVoz['synth'],
      criarFala: (texto) => new window.SpeechSynthesisUtterance(texto) as unknown as FalaBase,
      destacar: destacarNoDocumento,
    });
  }
  return leitorDoNavegador;
}

/** Para qualquer leitura em andamento (troca de página, de etapa, sair da conta). */
export function pararLeitura() {
  leitorDoNavegador?.parar();
}
