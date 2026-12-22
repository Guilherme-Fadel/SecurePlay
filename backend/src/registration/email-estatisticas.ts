import type { RedisService } from '../redis/redis.service';
import { getLocalDateKey } from '../common/utils/date.utils';
import type { CategoriaEmail } from './email-orcamento';

/**
 * Contagens de e-mails por tipo e resultado no dia (Brasília) e os últimos
 * envios que falharam, para o painel de saúde. Só tipo, resultado e horário:
 * nunca destinatário, assunto, token ou mensagem do provedor. Gravação em um
 * EVAL sem esperar resposta; falha do Redis é ignorada.
 */
export const TIPOS_EMAIL = [
  'verificacao',
  'definir_senha',
  'recuperar_senha',
  'recuperar_mfa',
  'orientacao_acesso',
  'responsavel_confirmacao',
  'responsavel_resumo',
  'relatorio_professor',
  'relatorio_escola',
  'outro',
] as const;
export type TipoEmail = (typeof TIPOS_EMAIL)[number];
export type ResultadoEmail = 'enviado' | 'falha' | 'sem_cota';

export const CHAVE_FALHAS_EMAIL = 'email:falhas';
export const MAX_FALHAS_EMAIL = 20;
export const TTL_ENVIOS_SEGUNDOS = 2 * 24 * 60 * 60;
export const TTL_FALHAS_SEGUNDOS = 7 * 24 * 60 * 60;

export const chaveDosEnvios = (dia: string) => `email:envios:${dia}`;

/** E-mail montado por outro módulo: o tipo sai do prefixo da chave de idempotência. */
export function tipoDoComposto(idempotencyKey: string): TipoEmail {
  if (idempotencyKey.startsWith('responsavel-confirmacao-'))
    return 'responsavel_confirmacao';
  if (idempotencyKey.startsWith('responsavel-resumo-'))
    return 'responsavel_resumo';
  if (idempotencyKey.startsWith('relatorio-semanal_professor-'))
    return 'relatorio_professor';
  if (idempotencyKey.startsWith('relatorio-mensal_escola-'))
    return 'relatorio_escola';
  return 'outro';
}

const SCRIPT_REGISTRAR = `
redis.call('HINCRBY', KEYS[1], ARGV[1], 1)
if ARGV[2] ~= '' then redis.call('HINCRBY', KEYS[1], ARGV[2], 1) end
redis.call('EXPIRE', KEYS[1], ARGV[3])
if ARGV[4] ~= '' then
  redis.call('LPUSH', KEYS[2], ARGV[4])
  redis.call('LTRIM', KEYS[2], 0, tonumber(ARGV[5]) - 1)
  redis.call('EXPIRE', KEYS[2], ARGV[6])
end
return 1
`;

export function registrarEnvioEmail(
  redis: RedisService | undefined,
  registro: {
    tipo: TipoEmail;
    categoria: CategoriaEmail;
    resultado: ResultadoEmail;
  },
  agora: Date = new Date(),
): void {
  if (!redis) return;
  const { tipo, categoria, resultado } = registro;
  try {
    redis
      .eval(
        SCRIPT_REGISTRAR,
        [chaveDosEnvios(getLocalDateKey(agora)), CHAVE_FALHAS_EMAIL],
        [
          `${tipo}:${resultado}`,
          // Consumo do orçamento por categoria: só quem passou pelo orçamento.
          resultado === 'sem_cota' ? '' : `categoria:${categoria}`,
          TTL_ENVIOS_SEGUNDOS,
          resultado === 'falha'
            ? JSON.stringify({ tipo, em: agora.toISOString() })
            : '',
          MAX_FALHAS_EMAIL,
          TTL_FALHAS_SEGUNDOS,
        ],
      )
      .catch(() => undefined);
  } catch {
    // Estatística é acessória: nunca atrapalha o envio.
  }
}

export interface EstatisticasEmail {
  porTipo: Array<{
    tipo: TipoEmail;
    enviados: number;
    falhas: number;
    semCota: number;
  }>;
  porCategoria: Record<CategoriaEmail, number>;
  falhasRecentes: Array<{ tipo: TipoEmail; em: string }>;
}

const SCRIPT_LER = `
return { redis.call('HGETALL', KEYS[1]), redis.call('LRANGE', KEYS[2], 0, tonumber(ARGV[1]) - 1) }
`;

const tipoValido = (valor: unknown): valor is TipoEmail =>
  (TIPOS_EMAIL as readonly unknown[]).includes(valor);

function lerFalha(item: unknown): EstatisticasEmail['falhasRecentes'] {
  try {
    const f = JSON.parse(String(item)) as { tipo?: unknown; em?: unknown };
    return tipoValido(f.tipo) && typeof f.em === 'string'
      ? [{ tipo: f.tipo, em: f.em }]
      : [];
  } catch {
    return []; // Item corrompido: ignora.
  }
}

export async function lerEstatisticasEmail(
  redis: RedisService,
  agora: Date = new Date(),
): Promise<EstatisticasEmail> {
  const [plano, falhas] = (await redis.eval(
    SCRIPT_LER,
    [chaveDosEnvios(getLocalDateKey(agora)), CHAVE_FALHAS_EMAIL],
    [MAX_FALHAS_EMAIL],
  )) as [unknown[] | undefined, unknown[] | undefined];
  const campos = new Map<string, number>();
  for (let i = 0; i + 1 < (plano?.length ?? 0); i += 2)
    campos.set(String(plano![i]), Number(plano![i + 1]) || 0);
  const porTipo = TIPOS_EMAIL.map((tipo) => ({
    tipo,
    enviados: campos.get(`${tipo}:enviado`) ?? 0,
    falhas: campos.get(`${tipo}:falha`) ?? 0,
    semCota: campos.get(`${tipo}:sem_cota`) ?? 0,
  })).filter((t) => t.enviados || t.falhas || t.semCota);
  const falhasRecentes = (falhas ?? []).flatMap(lerFalha);
  return {
    porTipo,
    porCategoria: {
      transacional: campos.get('categoria:transacional') ?? 0,
      resumo: campos.get('categoria:resumo') ?? 0,
    },
    falhasRecentes,
  };
}
