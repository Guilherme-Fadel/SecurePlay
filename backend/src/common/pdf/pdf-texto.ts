import { BadRequestException } from '@nestjs/common';
import { APPLICATION_TIME_ZONE } from '../utils/date.utils';

/** Texto das células do PDF: só caracteres da fonte embutida, datas de Brasília, tamanho limitado. */

export type FormatoExportacao = 'csv' | 'pdf';

/** `formato` da query: vazio = CSV (compatível com os links antigos). */
export function formatoDeExportacao(valor: unknown): FormatoExportacao {
  if (valor === undefined || valor === '' || valor === 'csv') return 'csv';
  if (valor === 'pdf') return 'pdf';
  throw new BadRequestException('Formato inválido');
}

const LIMITE_CELULA = 400;

const FORMATO_DATA_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: APPLICATION_TIME_ZONE,
  dateStyle: 'short',
  timeStyle: 'short',
});

/** "16/12/2026 20:55", no horário de Brasília (sem a vírgula do Intl, que quebrava a linha). */
export function dataHora(data: Date): string {
  return FORMATO_DATA_HORA.format(data).replace(', ', ' ');
}

/** Fora do alfabeto latino da fonte (emoji, outros alfabetos): fica a letra sem o acento ou nada. */
export function textoSeguro(texto: string): string {
  return texto
    .replace(/[\r\n\t]+/g, ' ')
    .replace(
      /[^\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018-\u201D\u2022\u2026\u20AC]/gu,
      (c) => {
        const base = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return /^[\u0020-\u007E\u00A0-\u00FF]+$/.test(base) ? base : '';
      },
    );
}

/** Datas ISO (com ou sem hora) viram data brasileira; o resto passa igual. */
function textoDeData(valor: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor))
    return valor.split('-').reverse().join('/');
  if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(valor) &&
    !Number.isNaN(Date.parse(valor))
  )
    return dataHora(new Date(valor));
  return valor;
}

/** Objeto (ex.: detalhes da auditoria) em "chave: valor · chave: valor", sem chaves e aspas de JSON. */
function textoDeObjeto(valor: unknown, prefixo = ''): string {
  if (Array.isArray(valor))
    return valor.map((v) => textoDeObjeto(v)).join(', ');
  if (valor === null || typeof valor !== 'object') {
    if (typeof valor === 'boolean') return valor ? 'sim' : 'não';
    return typeof valor === 'string' ? textoDeData(valor) : String(valor);
  }
  return Object.entries(valor as Record<string, unknown>)
    .map(([chave, v]) =>
      v !== null && typeof v === 'object' && !Array.isArray(v)
        ? textoDeObjeto(v, `${prefixo}${chave}.`)
        : `${prefixo}${chave}: ${textoDeObjeto(v)}`,
    )
    .join(' · ');
}

/** Valor da célula como texto de leitura: datas no horário de Brasília, sim/não, vazio = travessão. */
export function textoDaCelula(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return '–';
  let texto: string;
  if (valor instanceof Date)
    texto = Number.isNaN(valor.getTime()) ? '' : dataHora(valor);
  else if (typeof valor === 'boolean') texto = valor ? 'sim' : 'não';
  else if (typeof valor === 'number')
    texto = Number.isFinite(valor) ? String(valor).replace('.', ',') : '';
  else if (typeof valor === 'string') texto = textoDeData(valor);
  else texto = textoDeObjeto(valor);
  texto = textoSeguro(texto).trim();
  if (texto.length > LIMITE_CELULA)
    texto = `${texto.slice(0, LIMITE_CELULA - 1)}…`;
  return texto || '–';
}
