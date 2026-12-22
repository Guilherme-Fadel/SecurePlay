/**
 * CSV para planilhas brasileiras: separador `;`, BOM UTF-8 e quebra CRLF. Células que
 * começam com `=`, `+`, `-`, `@`, tab ou CR recebem um apóstrofo, para o Excel não
 * executá-las como fórmula (injeção de fórmula).
 */
const BOM = String.fromCharCode(0xfeff);
const PERIGOSAS = /^[=+\-@\t\r]/;

export type SeparadorCsv = ';' | ',';

export function celulaCsv(
  valor: unknown,
  separador: SeparadorCsv = ';',
): string {
  let texto = '';
  if (valor instanceof Date) texto = valor.toISOString();
  else if (typeof valor === 'string') texto = valor;
  else if (typeof valor === 'number' || typeof valor === 'boolean')
    texto = String(valor);
  else if (valor !== null && valor !== undefined) texto = JSON.stringify(valor);
  if (PERIGOSAS.test(texto)) texto = `'${texto}`;
  const precisaAspas = separador === ',' ? /[,;"\r\n]/ : /[;"\r\n]/;
  return precisaAspas.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

export function toCsv(cabecalho: string[], linhas: unknown[][]): string {
  return csvCom(cabecalho, linhas);
}

/**
 * Mesmo CSV com separador e BOM escolhidos: sistemas que importam o arquivo
 * (Moodle, Google Classroom) esperam vírgula e, às vezes, UTF-8 sem BOM. A
 * proteção contra fórmula vale em qualquer formato.
 */
export function csvCom(
  cabecalho: string[],
  linhas: unknown[][],
  opcoes: { separador?: SeparadorCsv; bom?: boolean } = {},
): string {
  const separador = opcoes.separador ?? ';';
  const corpo = [cabecalho, ...linhas]
    .map((linha) => linha.map((c) => celulaCsv(c, separador)).join(separador))
    .join('\r\n');
  return `${opcoes.bom === false ? '' : BOM}${corpo}\r\n`;
}
