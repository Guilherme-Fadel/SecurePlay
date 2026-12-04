import {
  AULA_DOCUMENTO_LIMITES as L,
  type AulaDocumento,
  type ChaveArquivo,
} from './aula-documento.contrato';

export interface ErroDocumento {
  /** Caminho do campo, por exemplo `etapas[0].blocos[2].texto`. */
  caminho: string;
  mensagem: string;
}

export type ResultadoValidacao =
  | { ok: true; documento: AulaDocumento }
  | { ok: false; erros: ErroDocumento[] };

export interface ContextoValidacao {
  /** Aula dona do documento: só chaves de arquivo desta aula são aceitas. */
  aulaId: number;
}

const MAX_ERROS = 50;

/** Caracteres de controle, exceto quebra de linha (tratada à parte). */
// eslint-disable-next-line no-control-regex
const CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
/**
 * Invisíveis que mudam a ordem ou escondem texto (bidi overrides, zero-width).
 * O U+200D (ZWJ) fica, porque compõe emojis.
 */
const INVISIVEIS =
  /[\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
/** Qualquer coisa que pareça abrir uma tag HTML, comentário ou declaração. */
const TAG_HTML = /<\s*[a-zA-Z!?/]/;
const ID = new RegExp(`^[a-z0-9][a-z0-9-]{0,${L.id - 1}}$`);

export class Coletor {
  readonly erros: ErroDocumento[] = [];
  private readonly ids = new Set<string>();

  constructor(readonly aulaId: number) {}

  erro(caminho: string, mensagem: string) {
    if (this.erros.length < MAX_ERROS) this.erros.push({ caminho, mensagem });
  }

  get cheio() {
    return this.erros.length >= MAX_ERROS;
  }

  /** Objeto simples, só com as chaves permitidas. Devolve `null` se não for objeto. */
  objeto(
    valor: unknown,
    caminho: string,
    permitidas: readonly string[],
  ): Record<string, unknown> | null {
    if (
      typeof valor !== 'object' ||
      valor === null ||
      Array.isArray(valor) ||
      Object.prototype.toString.call(valor) !== '[object Object]'
    ) {
      this.erro(caminho, 'Formato inválido');
      return null;
    }
    const registro = valor as Record<string, unknown>;
    for (const chave of Object.keys(registro)) {
      if (!permitidas.includes(chave)) {
        this.erro(`${caminho}.${chave.slice(0, 40)}`, 'Campo não permitido');
      }
    }
    return registro;
  }

  lista(valor: unknown, caminho: string, max: number, min = 0): unknown[] {
    if (!Array.isArray(valor)) {
      this.erro(caminho, 'Deve ser uma lista');
      return [];
    }
    if (valor.length > max) {
      this.erro(caminho, `No máximo ${max} itens`);
      return valor.slice(0, max);
    }
    if (valor.length < min) this.erro(caminho, `No mínimo ${min} itens`);
    return valor;
  }

  id(valor: unknown, caminho: string): string {
    if (typeof valor !== 'string' || !ID.test(valor)) {
      this.erro(caminho, 'Identificador inválido');
      return '';
    }
    if (this.ids.has(valor)) this.erro(caminho, 'Identificador repetido');
    this.ids.add(valor);
    return valor;
  }

  texto(
    valor: unknown,
    caminho: string,
    max: number,
    multilinha = false,
  ): string {
    if (valor === undefined || valor === null) return '';
    if (typeof valor !== 'string') {
      this.erro(caminho, 'Deve ser texto');
      return '';
    }
    let texto = valor
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, ' ')
      .replace(CONTROLE, '')
      .replace(INVISIVEIS, '')
      .normalize('NFC');
    if (multilinha) {
      texto = texto
        .split('\n')
        .map((linha) => linha.trimEnd())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n');
    } else if (texto.includes('\n')) {
      this.erro(caminho, 'Não pode ter quebra de linha');
      texto = texto.replace(/\n+/g, ' ');
    }
    texto = texto.trim();
    if (texto.length > max) this.erro(caminho, `No máximo ${max} caracteres`);
    if (TAG_HTML.test(texto)) {
      this.erro(caminho, 'Use texto simples: tags HTML não são aceitas');
    }
    return texto;
  }

  inteiro(valor: unknown, caminho: string, min: number, max: number): number {
    if (
      !Number.isInteger(valor) ||
      (valor as number) < min ||
      (valor as number) > max
    ) {
      this.erro(caminho, `Deve ser um número inteiro entre ${min} e ${max}`);
      return min;
    }
    return valor as number;
  }

  booleano(valor: unknown, caminho: string, padrao: boolean): boolean {
    if (valor === undefined) return padrao;
    if (typeof valor !== 'boolean') {
      this.erro(caminho, 'Deve ser verdadeiro ou falso');
      return padrao;
    }
    return valor;
  }

  opcao<T extends string>(
    valor: unknown,
    caminho: string,
    opcoes: readonly T[],
  ): T {
    if (typeof valor !== 'string' || !opcoes.includes(valor as T)) {
      this.erro(caminho, 'Opção inválida');
      return opcoes[0];
    }
    return valor as T;
  }

  arquivo(
    valor: unknown,
    caminho: string,
    tipo: 'imagem' | 'video',
  ): ChaveArquivo {
    if (valor === undefined || valor === null) return null;
    if (
      typeof valor !== 'string' ||
      !chaveArquivoValida(valor, this.aulaId, tipo)
    ) {
      this.erro(
        caminho,
        tipo === 'video'
          ? 'Vídeo inválido: envie um MP4 por esta aula'
          : 'Imagem inválida: envie PNG, JPG ou WebP por esta aula',
      );
      return null;
    }
    return valor;
  }
}

/**
 * Chave S3 aceita num documento: só arquivos desta aula, enviados pelo upload do
 * admin (formato novo `midia/<hex>`) ou pelo formato legado (`video.mp4`, `pages/N`).
 * URLs, caminhos relativos e chaves de outras aulas são recusados.
 */
export function chaveArquivoValida(
  chave: string,
  aulaId: number,
  tipo: 'imagem' | 'video',
): boolean {
  if (!Number.isInteger(aulaId) || aulaId < 1) return false;
  const base = `^modulos/[1-9]\\d{0,9}/aulas/${aulaId}/`;
  const resto =
    tipo === 'video'
      ? '(?:video|midia/[0-9a-f]{24})\\.mp4$'
      : '(?:pages/[1-9]\\d{0,3}|midia/[0-9a-f]{24})\\.(?:png|jpg|webp)$';
  return chave.length <= 200 && new RegExp(base + resto).test(chave);
}
