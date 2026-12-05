/**
 * Limpeza de dados pessoais antes de qualquer envio ao Sentry (LGPD: a plataforma
 * atende crianças). É a segunda barreira: o init já desliga a coleta de corpo,
 * cookies, cabeçalhos, query string e dados de usuário (dataCollection). Aqui o que
 * sobra é reduzido ao mínimo útil para depurar: rota sem query, mensagem de erro
 * sem e-mails/números/textos entre aspas e, do usuário, só o id.
 *
 * O frontend tem uma cópia desta lógica em frontend/src/lib/sentryScrub.ts: mantenha
 * as duas iguais. Sem imports de propósito, para os testes rodarem sem o SDK.
 */

type Dict = Record<string, unknown>;

export const REDIGIDO = '[redigido]';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const URL_ABSOLUTA = /\bhttps?:\/\/[^\s'"<>]+/gi;
// CPF, telefone, matrícula etc.: 6+ dígitos, com ou sem pontuação no meio.
const NUMERO_LONGO = /\d(?:[\d.\-/ ]{4,}\d)/g;
const ENTRE_ASPAS = /'[^']*'|"[^"]*"|`[^`]*`/g;
// Segmento de caminho que parece token (convite, redefinição de senha, hash).
const SEGMENTO_OPACO = /^[A-Za-z0-9_-]{24,}$/;

/** Tira query e fragmento e troca segmentos com cara de token por ':token'. */
export function scrubUrl(url: string): string {
  const semQuery = url.replace(/[?#].*$/s, '');
  const origem = /^[a-z][a-z0-9+.-]*:\/\/[^/]*/i.exec(semQuery)?.[0] ?? '';
  const caminho = semQuery
    .slice(origem.length)
    .split('/')
    .map((parte) => (SEGMENTO_OPACO.test(parte) ? ':token' : parte))
    .join('/');
  return origem + caminho;
}

/** Remove de texto livre o que pode identificar alguém. Conservador de propósito. */
export function scrubText(texto: string): string {
  return texto
    .replace(URL_ABSOLUTA, (url) => scrubUrl(url))
    .replace(JWT, '[token]')
    .replace(BEARER, '$1 [token]')
    .replace(EMAIL, '[email]')
    .replace(ENTRE_ASPAS, REDIGIDO)
    .replace(NUMERO_LONGO, '[numero]');
}

function isDict(valor: unknown): valor is Dict {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Erro esperado do cliente (4xx): Nest HttpException ou resposta do axios. */
export function isClientError(erro: unknown): boolean {
  if (!isDict(erro)) return false;
  const getStatus = erro.getStatus;
  if (typeof getStatus === 'function') {
    const status: unknown = getStatus.call(erro);
    return typeof status === 'number' && status < 500;
  }
  if (erro.isAxiosError === true) {
    const response = erro.response;
    const status = isDict(response) ? response.status : undefined;
    // Sem resposta (rede/offline) também não é falha do sistema para alertar.
    return typeof status !== 'number' || status < 500;
  }
  return false;
}

function scrubRequest(request: unknown): Dict | undefined {
  if (!isDict(request)) return undefined;
  const limpo: Dict = {};
  if (typeof request.method === 'string') limpo.method = request.method;
  if (typeof request.url === 'string') limpo.url = scrubUrl(request.url);
  return limpo;
}

function scrubUser(user: unknown): Dict | undefined {
  if (!isDict(user)) return undefined;
  const id = user.id;
  return typeof id === 'string' || typeof id === 'number'
    ? { id: String(id) }
    : undefined;
}

const CHAVES_DE_URL =
  /^(url|href|from|to)$|(^|\.)(url|full|target|route|path)$/i;
const CHAVES_PROIBIDAS =
  /body|data|payload|query|search|cookie|header|authorization|password|senha|token|email|params|args/i;

/** Valores de `data` de breadcrumbs e spans: some com corpo/query, limpa URLs e textos. */
function scrubData(data: unknown): Dict | undefined {
  if (!isDict(data)) return undefined;
  const limpo: Dict = {};
  for (const [chave, valor] of Object.entries(data)) {
    if (CHAVES_PROIBIDAS.test(chave) && !CHAVES_DE_URL.test(chave)) continue;
    if (typeof valor === 'string') {
      limpo[chave] = CHAVES_DE_URL.test(chave)
        ? scrubUrl(valor)
        : scrubText(valor);
    } else if (typeof valor === 'number' || typeof valor === 'boolean') {
      limpo[chave] = valor;
    }
  }
  return limpo;
}

export function scrubBreadcrumb<T extends object>(breadcrumb: T): T | null {
  const limpo = { ...breadcrumb } as Dict;
  const categoria = typeof limpo.category === 'string' ? limpo.category : '';
  // Console pode ter qualquer coisa; ui.* traz seletores e textos da tela.
  if (categoria === 'console' || categoria.startsWith('ui.')) return null;
  if (typeof limpo.message === 'string')
    limpo.message = scrubText(limpo.message);
  if ('data' in limpo) limpo.data = scrubData(limpo.data);
  return limpo as unknown as T;
}

function scrubException(exception: unknown): unknown {
  if (!isDict(exception) || !Array.isArray(exception.values)) return exception;
  return {
    ...exception,
    values: exception.values.map((valor: unknown) =>
      isDict(valor) && typeof valor.value === 'string'
        ? { ...valor, value: scrubText(valor.value) }
        : valor,
    ),
  };
}

function scrubSpans(spans: unknown): unknown {
  if (!Array.isArray(spans)) return spans;
  return spans.map((span: unknown) => {
    if (!isDict(span)) return span;
    const limpo: Dict = { ...span };
    if (typeof limpo.description === 'string')
      limpo.description = scrubText(limpo.description);
    if ('data' in limpo) limpo.data = scrubData(limpo.data);
    return limpo;
  });
}

function scrubNomeDeSpan(nome: string): string {
  const http = /^([A-Z]+) (\S+)$/.exec(nome);
  if (http) return `${http[1]} ${scrubUrl(http[2])}`;
  return nome.startsWith('/') ? scrubUrl(nome) : scrubText(nome);
}

/**
 * beforeSendSpan (SDK v11 envia spans em streaming): nome sem query nem literais e
 * atributos sem corpo, query, cabeçalhos ou parâmetros de SQL.
 */
export function scrubSpan<T extends object>(span: T): T {
  const limpo = { ...span } as Dict;
  if (typeof limpo.name === 'string') limpo.name = scrubNomeDeSpan(limpo.name);
  if ('attributes' in limpo)
    limpo.attributes = scrubData(limpo.attributes) ?? {};
  return limpo as unknown as T;
}

const CHAVES_DE_TRACE = ['trace_id', 'span_id', 'op', 'status'];

/** De `contexts` só sobra o trace (ids, op e status): runtime, device, app etc. saem. */
function scrubContexts(contexts: unknown): Dict | undefined {
  if (!isDict(contexts) || !isDict(contexts.trace)) return undefined;
  const trace: Dict = {};
  for (const chave of CHAVES_DE_TRACE) {
    const valor = contexts.trace[chave];
    if (typeof valor === 'string') trace[chave] = valor;
  }
  return { trace };
}

/** Tags permitidas; as demais (inclusive de integrações e do SDK) são removidas. */
const TAGS_PERMITIDAS = new Set([
  'request_id',
  'handled',
  'mechanism',
  'level',
]);
const VALOR_DE_TAG = /^[A-Za-z0-9._:-]{1,128}$/;

function scrubTags(tags: unknown): Dict | undefined {
  if (!isDict(tags)) return undefined;
  const limpo: Dict = {};
  for (const [chave, valor] of Object.entries(tags)) {
    if (!TAGS_PERMITIDAS.has(chave)) continue;
    if (typeof valor === 'boolean' || typeof valor === 'number')
      limpo[chave] = valor;
    else if (typeof valor === 'string' && VALOR_DE_TAG.test(valor))
      limpo[chave] = valor;
  }
  return limpo;
}

/** Contexto do evento: trace, tags permitidas, requisição e usuário (só o id). */
function scrubContexto(limpo: Dict): void {
  if ('contexts' in limpo) limpo.contexts = scrubContexts(limpo.contexts);
  if ('tags' in limpo) limpo.tags = scrubTags(limpo.tags);
  if ('request' in limpo) limpo.request = scrubRequest(limpo.request);
  if ('user' in limpo) limpo.user = scrubUser(limpo.user);
}

/**
 * beforeSend. Devolve null para descartar erros 4xx (não são falha do sistema) e,
 * nos demais, só os campos necessários, já limpos. Não é usado em
 * beforeSendTransaction: no SDK v11 o padrão é span streaming, que ignora essa opção
 * (deprecated, sai na v12); spans passam por scrubSpan (beforeSendSpan).
 */
export function scrubEvent<T extends object>(
  event: T,
  hint?: { originalException?: unknown },
): T | null {
  if (hint && isClientError(hint.originalException)) return null;

  const limpo = { ...event } as Dict;
  delete limpo.extra;
  delete limpo.server_name;

  scrubContexto(limpo);
  if (typeof limpo.message === 'string')
    limpo.message = scrubText(limpo.message);
  if (isDict(limpo.logentry)) {
    const mensagem = limpo.logentry.message;
    limpo.logentry =
      typeof mensagem === 'string' ? { message: scrubText(mensagem) } : {};
  }
  if (typeof limpo.transaction === 'string')
    limpo.transaction = scrubUrl(limpo.transaction);
  if ('exception' in limpo) limpo.exception = scrubException(limpo.exception);
  if ('spans' in limpo) limpo.spans = scrubSpans(limpo.spans);
  if (Array.isArray(limpo.breadcrumbs)) {
    limpo.breadcrumbs = (limpo.breadcrumbs as unknown[])
      .filter(isDict)
      .map((b) => scrubBreadcrumb(b))
      .filter((b): b is Dict => b !== null);
  }
  return limpo as unknown as T;
}

/** Taxa de amostragem de traces: número entre 0 e 1; padrão 0 (desligado). */
export function sampleRate(valor: string | undefined, padrao = 0): number {
  const numero = Number(valor);
  if (valor === undefined || valor.trim() === '' || !Number.isFinite(numero))
    return padrao;
  return Math.min(1, Math.max(0, numero));
}
