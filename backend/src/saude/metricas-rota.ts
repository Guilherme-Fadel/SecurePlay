/**
 * Rota normalizada das métricas: método + padrão registrado no Fastify
 * (`/turmas/:id/alunos`), nunca a URL crua. Mesmo o padrão passa por uma
 * segunda limpeza: segmento que pareça id, e-mail ou token vira `:valor`, e
 * só sobra um conjunto curto de caracteres. Assim nenhuma chave do Redis
 * carrega dado pessoal, id ou token, e a quantidade de rotas fica limitada às
 * rotas da aplicação.
 */
const METODOS = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

export const ROTA_DESCONHECIDA = '(sem rota)';
const MAX_SEGMENTO = 40;
const MAX_CAMINHO = 160;

const SO_DIGITOS = /^\d+$/;
const UUID =
  /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const HEX_LONGO = /^[0-9a-f]{16,}$/i;
// Letras e dígitos misturados e longos: cara de token ou hash.
const TOKEN = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_-]{20,}$/;

function segmentoSeguro(segmento: string): string {
  if (!segmento) return segmento;
  if (segmento.startsWith(':')) {
    // `:id(^\\d+)` → `:id`: a expressão do parâmetro não interessa.
    const nome = /^:([A-Za-z0-9_]{1,32})/.exec(segmento)?.[1];
    return nome ? `:${nome}` : ':param';
  }
  if (segmento === '*') return '*';
  if (
    SO_DIGITOS.test(segmento) ||
    UUID.test(segmento) ||
    HEX_LONGO.test(segmento) ||
    TOKEN.test(segmento) ||
    segmento.includes('@') ||
    segmento.length > MAX_SEGMENTO
  )
    return ':valor';
  return segmento.replace(/[^A-Za-z0-9._~-]/g, '_');
}

export function normalizarRota(
  metodo: string | undefined,
  padrao: string | undefined,
): string {
  const verbo = metodo?.toUpperCase() ?? '';
  const prefixo = METODOS.has(verbo) ? verbo : 'OUTRO';
  if (!padrao) return `${prefixo} ${ROTA_DESCONHECIDA}`;
  const caminho = padrao
    .split(/[?#]/)[0]
    .split('/')
    .map(segmentoSeguro)
    .join('/')
    .slice(0, MAX_CAMINHO);
  return `${prefixo} ${caminho || '/'}`;
}

/** Preflight de CORS e o /health do Render só fazem ruído nas métricas. */
export function ignorarNasMetricas(
  metodo: string | undefined,
  padrao: string | undefined,
): boolean {
  return metodo?.toUpperCase() === 'OPTIONS' || padrao === '/health';
}
