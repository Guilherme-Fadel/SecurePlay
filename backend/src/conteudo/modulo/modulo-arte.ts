/**
 * Arte do módulo, guardada em `modulo.thumbnail`. Só dois formatos são gravados pelo admin:
 * - `galeria:<nome>`: uma das artes que já vêm no frontend (lista abaixo);
 * - chave S3 enviada pelo admin para este módulo: `modulos/<id>/arte/<24 hex>.<ext>`.
 * URL nunca é aceita: a chave é assinada no servidor na hora de mostrar.
 */

export const GALERIA_MODULOS = [
  'module-foundations',
  'module-passwords',
  'module-authentication',
  'module-detectives',
  'module-phishing',
  'module-privacy',
  'module-navigation',
  'icon-book',
] as const;

const PREFIXO_GALERIA = 'galeria:';
const ARTE_ENVIADA =
  /^modulos\/([1-9]\d{0,9})\/arte\/[0-9a-f]{24}\.(?:png|jpg|webp)$/;

export function chaveDeArteEnviada(
  valor: string | null | undefined,
): valor is string {
  return typeof valor === 'string' && ARTE_ENVIADA.test(valor);
}

/** O valor pode ser gravado como arte deste módulo? */
export function arteAceita(valor: string | null, moduloId: number): boolean {
  if (valor === null) return true;
  if (valor.startsWith(PREFIXO_GALERIA)) {
    return (GALERIA_MODULOS as readonly string[]).includes(
      valor.slice(PREFIXO_GALERIA.length),
    );
  }
  const m = ARTE_ENVIADA.exec(valor);
  return m !== null && Number(m[1]) === moduloId;
}
