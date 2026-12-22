import { BadRequestException } from '@nestjs/common';

export const LOGO_CONTENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const CONTENT_UPLOAD_TYPES = {
  thumbnail: ['image/png', 'image/jpeg', 'image/webp'],
  video: ['video/mp4'],
  page: ['image/png', 'image/jpeg', 'image/webp'],
} as const;

export const MAX_UPLOAD_BYTES = {
  logo: 2 * 1024 * 1024,
  thumbnail: 2 * 1024 * 1024,
  page: 5 * 1024 * 1024,
  video: 200 * 1024 * 1024,
} as const;

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
};

export function extensionForUpload(
  type: keyof typeof CONTENT_UPLOAD_TYPES,
  contentType: string,
) {
  if (!CONTENT_UPLOAD_TYPES[type].includes(contentType as never)) {
    throw new BadRequestException(
      'Tipo de arquivo não permitido para este conteúdo',
    );
  }
  return EXTENSIONS[contentType];
}

export function extensionForLogo(contentType: string) {
  if (
    !LOGO_CONTENT_TYPES.includes(
      contentType as (typeof LOGO_CONTENT_TYPES)[number],
    )
  ) {
    throw new BadRequestException('O logo deve ser PNG, JPEG ou WebP');
  }
  return EXTENSIONS[contentType];
}

export function isCompanyLogoKey(companyId: number, source: string) {
  const prefix = `empresas/${companyId}/`;
  return (
    source.startsWith(prefix) &&
    /^logo-[0-9a-f]{24}\.(png|jpg|webp)$/.test(source.slice(prefix.length))
  );
}

/**
 * Prefixos do bucket que guardam mídia servida ao navegador (artes, conquistas,
 * colecionáveis, logos, conteúdo dos módulos e interface). `backups/` (dump cifrado
 * do banco, ver scripts/backup-mysql.cjs) fica de fora de propósito.
 */
export const MEDIA_KEY_PREFIXES = [
  'achievements/',
  'challenges/',
  'collectibles/',
  'empresas/',
  'modulos/',
  'ui/',
] as const;

const PREFIXOS_PROIBIDOS = ['backups/'];

/**
 * Chave que a API nunca assina para leitura: backups e caminhos com segmentos vazios,
 * `.` ou `..` (alguns provedores S3-compatíveis normalizam o caminho e escapariam do
 * prefixo).
 */
export function isForbiddenGetKey(key: string): boolean {
  const segmentos = key.split('/');
  return (
    !key ||
    PREFIXOS_PROIBIDOS.some((prefixo) => key.startsWith(prefixo)) ||
    segmentos.some(
      (segmento, i) =>
        segmento === '.' ||
        segmento === '..' ||
        (segmento === '' && i < segmentos.length - 1),
    )
  );
}

/** Chave de mídia: dentro de um dos prefixos de mídia e sem nada proibido. */
export function isMediaKey(key: string): boolean {
  return (
    !isForbiddenGetKey(key) &&
    MEDIA_KEY_PREFIXES.some(
      (prefixo) => key.startsWith(prefixo) && key.length > prefixo.length,
    )
  );
}
