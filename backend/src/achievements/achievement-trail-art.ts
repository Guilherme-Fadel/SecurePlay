import type { S3Service } from '../conteudo/s3/s3.service';
import { Achievement } from './entities/achievement.entity';
import { UsuarioAchievement } from './entities/usuario-achievement.entity';
import { isUploadedArt } from './achievement-editor-rules';

/**
 * Arte de cada conquista na trilha: a da galeria vai como `galeria:<nome>` (o
 * frontend tem o arquivo), a enviada pelo console é assinada aqui e referências
 * antigas `s3://` seguem sem assinatura (o frontend usa a arte pelo slug).
 * Falha ao assinar nunca derruba a trilha: a conquista fica sem arte.
 */
export async function resolveTrailArtworks(
  definitions: Achievement[],
  s3: Pick<S3Service, 'resolveImageUrl'> | undefined,
): Promise<Map<number, string | null>> {
  const entries = await Promise.all(
    definitions.map(async (definition): Promise<[number, string | null]> => {
      const source = definition.image_url?.trim() ?? null;
      if (!isUploadedArt(source)) {
        return [
          definition.id,
          source && !source.startsWith('s3://') ? source : null,
        ];
      }
      try {
        return [definition.id, (await s3?.resolveImageUrl(source)) ?? null];
      } catch {
        return [definition.id, null];
      }
    }),
  );
  return new Map(entries);
}

/**
 * Desativar esconde a conquista de quem não ganhou; quem já ganhou continua
 * vendo. `active` ausente (fixtures antigas) conta como ativa.
 */
export function isVisibleInTrail(
  definition: Pick<Achievement, 'active'>,
  record: Pick<UsuarioAchievement, 'unlocked'> | undefined,
): boolean {
  return definition.active !== false || record?.unlocked === true;
}
