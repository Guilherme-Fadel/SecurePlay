/**
 * CSV para planilhas brasileiras: separador `;`, BOM UTF-8 e quebra CRLF. Células que
 * começam com `=`, `+`, `-`, `@`, tab ou CR recebem um apóstrofo, para o Excel não
 * executá-las como fórmula (injeção de fórmula).
 */
const BOM = String.fromCharCode(0xfeff);
const PERIGOSAS = /^[=+\-@\t\r]/;

export function celulaCsv(valor: unknown): string {
  let texto = '';
  if (valor instanceof Date) texto = valor.toISOString();
  else if (typeof valor === 'string') texto = valor;
  else if (typeof valor === 'number' || typeof valor === 'boolean')
    texto = String(valor);
  else if (valor !== null && valor !== undefined) texto = JSON.stringify(valor);
  if (PERIGOSAS.test(texto)) texto = `'${texto}`;
  return /[;"\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

export function toCsv(cabecalho: string[], linhas: unknown[][]): string {
  const todas = [cabecalho, ...linhas];
  return `${BOM}${todas.map((linha) => linha.map(celulaCsv).join(';')).join('\r\n')}\r\n`;
}
