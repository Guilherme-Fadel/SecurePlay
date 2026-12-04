import { useCurrentUser } from '@/hooks/useCurrentUser';
import type { useAchievementShop } from '@/hooks/useAchievements';
import type { getAchievementTrail } from '@/services/achievements';
import { CharacterFittingRoom } from './CharacterFittingRoom';
import { CollectiblesEmpty, CollectiblesError, CollectiblesLoading } from './CollectiblesStates';
import { profileLevel } from './collectiblesModel';
import '@/styles/collectibles.css';

type Trail = Awaited<ReturnType<typeof getAchievementTrail>>;

/**
 * Conquistas › Colecionáveis: o Personagem (palco, placar, encaixes e kits).
 * Saldo, posse, exigência e compra vêm do backend via `useAchievementShop`.
 */
export function CollectiblesView({ shopState, trail }: { shopState: ReturnType<typeof useAchievementShop>; trail: Trail | null }) {
  const { data: shop, error, refetch } = shopState;
  const { user } = useCurrentUser();

  if (!shop) return error ? <CollectiblesError onRetry={refetch} /> : <CollectiblesLoading />;
  if (shop.items.length === 0 && shop.kits.length === 0) return <CollectiblesEmpty />;

  return (
    <div className="cole-v">
      <CharacterFittingRoom shop={shop} shopState={shopState} trail={trail} user={user} level={profileLevel(trail, user)} />
    </div>
  );
}
