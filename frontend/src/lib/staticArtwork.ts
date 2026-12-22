import { urlSegura } from '@/lib/aulaDocumento/urlSegura';
import type { Modulo } from '@/services/conteudo';

type AssetMap = Record<string, string>;

function mapByFileName(files: Record<string, string>): AssetMap {
  return Object.fromEntries(
    Object.entries(files).map(([path, url]) => {
      const segments = path.split('/');
      const fileName = segments[segments.length - 1] ?? path;
      return [fileName.replace(/\.(?:png|webp)$/i, ''), url];
    }),
  );
}

const missionRoomFiles = import.meta.glob<string>(
  '../assets/static/mission-room/*.{png,webp}',
  { eager: true, query: '?url', import: 'default' },
);
const achievementFiles = import.meta.glob<string>(
  '../assets/static/achievements/*.webp',
  { eager: true, query: '?url', import: 'default' },
);
/* Artes dos módulos recortadas: sem a margem transparente do original, cada
   arte ocupa o mesmo quadrado e todas aparecem do mesmo tamanho na moldura. */
const moduleArtFiles = import.meta.glob<string>(
  '../assets/static/module-art/*.webp',
  { eager: true, query: '?url', import: 'default' },
);
const gameFiles = import.meta.glob<string>(
  '../assets/static/games/*.webp',
  { eager: true, query: '?url', import: 'default' },
);

export const missionRoomAssets = mapByFileName(missionRoomFiles);
export const achievementAssets = mapByFileName(achievementFiles);
export const gameAssets = mapByFileName(gameFiles);
const moduleArtAssets = mapByFileName(moduleArtFiles);

const moduleArtworkByTitle: Record<string, string> = {
  'guardioes das senhas': moduleArtAssets['module-passwords'],
  'detetives da internet': moduleArtAssets['module-detectives'],
  'herois da privacidade': moduleArtAssets['module-privacy'],
  'defensores do dispositivo': moduleArtAssets['module-navigation'],
  'fundamentos de seguranca': moduleArtAssets['module-foundations'],
  'senhas e autenticacao': moduleArtAssets['module-authentication'],
  'phishing e engenharia social': moduleArtAssets['module-phishing'],
};

const moduleArtworkByKey: Record<string, string> = moduleArtAssets;

const gameAliases: Record<string, string> = {
  'caca-phishing-pixel': 'caca-phishing',
  'classificacao-dados-pixel': 'classificacao-dados',
  'quiz-relampago-pixel': 'quiz-relampago',
  'termotech-pixel': 'termotech',
};

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function assetKeyFromReference(source?: string | null): string | null {
  if (!source) return null;
  const cleanSource = source.split(/[?#]/, 1)[0].replace(/\\/g, '/');
  const segments = cleanSource.split('/');
  const fileName = segments[segments.length - 1] ?? cleanSource;
  const key = fileName.replace(/\.(?:jpe?g|png|svg|webp)$/i, '');
  return key || null;
}

/** Artes prontas que o admin pode escolher (mesma lista de `modulo-arte.ts` no backend). */
export const MODULE_ART_GALLERY = [
  'module-foundations', 'module-passwords', 'module-authentication', 'module-detectives',
  'module-phishing', 'module-privacy', 'module-navigation', 'icon-book',
] as const;

export function moduleGalleryArt(key: string): string | null {
  return (MODULE_ART_GALLERY as readonly string[]).includes(key) ? moduleArtAssets[key] ?? null : null;
}

const GALLERY_PREFIX = 'galeria:';
const UPLOADED_ART = /^modulos\/[1-9]\d*\/arte\/[0-9a-f]{24}\.(?:png|jpg|webp)$/;

/** Arte escolhida no admin: da galeria ou enviada (URL assinada https). Null quando não há. */
export function chosenModuleArtwork(thumbnail: string | null | undefined, artworkUrl: string | null | undefined): string | null {
  if (thumbnail?.startsWith(GALLERY_PREFIX)) return moduleGalleryArt(thumbnail.slice(GALLERY_PREFIX.length));
  if (thumbnail && UPLOADED_ART.test(thumbnail)) return urlSegura(artworkUrl);
  return null;
}

export function getModuleArtwork(
  modulo: Pick<Modulo, 'title' | 'thumbnail' | 'artworkUrl'>,
): string {
  // A arte escolhida no admin vence; HomeHero/HomeJourney passam só artworkUrl e caem no título.
  const chosen = chosenModuleArtwork(modulo.thumbnail, modulo.artworkUrl);
  if (chosen) return chosen;
  const titleArtwork = moduleArtworkByTitle[normalize(modulo.title)];
  if (titleArtwork) return titleArtwork;

  for (const reference of [modulo.artworkUrl, modulo.thumbnail]) {
    const key = assetKeyFromReference(reference);
    if (key && moduleArtworkByKey[key]) return moduleArtworkByKey[key];
  }

  return moduleArtAssets['icon-book'];
}

/** Artes prontas de conquista que o console oferece (mesma lista de `ACHIEVEMENT_GALLERY` no backend). */
export const ACHIEVEMENT_GALLERY = [
  'sentinela-primeira-missao', 'sentinela-em-acao', 'sentinela-veterano', 'sentinela-implacavel',
  'especialista-primeira-aula', 'especialista-dedicado', 'especialista-da-academia', 'mestre-do-conhecimento',
  'investigador-primeira-partida', 'investigador-dez-partidas', 'investigador-perfeito', 'investigador-lendario',
  'consistencia-primeiro-dia', 'consistencia-tres-dias', 'consistencia-sete-dias', 'consistencia-trinta-dias',
  'elite-nivel-dois', 'elite-nivel-cinco', 'elite-nivel-dez', 'elite-vinte-cinco-mil',
] as const;

export function achievementGalleryArt(key: string): string | null {
  return (ACHIEVEMENT_GALLERY as readonly string[]).includes(key) ? achievementAssets[key] ?? null : null;
}

/** Selo enviado pelo console de conquistas (URL assinada do bucket, `collectibles/<uuid>`). */
const UPLOADED_ACHIEVEMENT_ART = /^https?:\/\/[^?#]*\/collectibles\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|svg)(?:[?#]|$)/;

export function getAchievementArtwork(
  slug?: string | null,
  source?: string | null,
): string | null {
  // A arte escolhida no console (galeria ou selo enviado) vence a arte padrão pelo slug.
  if (source?.startsWith(GALLERY_PREFIX)) return achievementGalleryArt(source.slice(GALLERY_PREFIX.length));
  if (source && UPLOADED_ACHIEVEMENT_ART.test(source)) return source;
  if (slug && achievementAssets[slug]) return achievementAssets[slug];
  const sourceKey = assetKeyFromReference(source);
  if (sourceKey && achievementAssets[sourceKey]) return achievementAssets[sourceKey];
  return source && /^(?:https?:\/\/|\/)/.test(source) ? source : null;
}

export function getGameArtwork(
  source: string | null | undefined,
  slug: string,
): string {
  if (gameAssets[slug]) return gameAssets[slug];
  const sourceKey = assetKeyFromReference(source);
  const localKey = sourceKey ? (gameAliases[sourceKey] ?? sourceKey) : null;
  if (localKey && gameAssets[localKey]) return gameAssets[localKey];
  return source && /^(?:https?:\/\/|\/)/.test(source) ? source : '';
}
