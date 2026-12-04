import { Archive, Eye, Plus } from 'lucide-react';
import { BRAND_CHARACTER_BODY } from '@/components/shared/BrandCharacter';
import { CharacterAvatar } from '@/components/shared/Character/CharacterAvatar';
import { CharacterThumb } from '@/components/sections/HomePage/Awards/CharacterThumb';
import { DigitalKeyIcon } from '@/components/ui/visuals/DigitalKeyIcon';
import { cn } from '@/lib/utils';
import '@/styles/character-fitting.css';
import { useArtSize } from './useArtSize';
import { cardBadges, collectibleStatus, isKit, isOffStripArt, OFF_STRIP_BADGE, kitLook, piecesLabel, priceLabel, rarityName, rowActions, slotLabel, statusLabel, type CollectibleRow } from './adminCollectiblesModel';

export interface CollectibleCardProps {
  row: CollectibleRow;
  busy: boolean;
  onEdit: (row: CollectibleRow) => void;
  onToggle: (row: CollectibleRow) => void;
}

/** Arte do cartão: o item com seu ajuste e camada, ou o personagem padrão vestindo as peças do kit. */
function CardArt({ row }: { row: CollectibleRow }) {
  if (!isKit(row)) return <CharacterThumb source={row} size={96} />;
  return <CharacterAvatar look={kitLook(row)} color={BRAND_CHARACTER_BODY} variant="full" />;
}

/** Tema do card: a arte é uma faixa 8:1 e o cartão a mostra inteira, em largura maior. */
const isStrip = (row: CollectibleRow) => !isKit(row) && row.type === 'card';

/** Selos do cartão; no tema do card, avisa quando a arte salva não é a faixa 8:1. */
function CardBadges({ row }: { row: CollectibleRow }) {
  const art = isKit(row) ? null : row;
  const artSize = useArtSize(art?.type === 'card' ? art.artUrl : null);
  const offStrip = art !== null && isOffStripArt(art, artSize);
  const badges = cardBadges(row);
  if (badges.length === 0 && !offStrip) return null;
  return <span className="collectible-card-badges">
    {offStrip && <span className="collectible-badge is-warning">{OFF_STRIP_BADGE}</span>}
    {badges.map((badge) => <span key={badge} className="collectible-badge">{badge}</span>)}
  </span>;
}

/** Cartão clicável inteiro (abre a edição); publicar/tirar da loja é um botão só de ícone ao lado, fora do botão principal. */
export function CollectibleCard({ row, busy, onEdit, onToggle }: CollectibleCardProps) {
  const publish = rowActions(row).publish;
  const status = collectibleStatus(row);
  const strip = isStrip(row);
  const detailId = `collectible-card-${isKit(row) ? 'kit' : 'item'}-${row.id}`;
  const toggleLabel = `${publish ? 'Publicar' : 'Tirar da loja'} ${row.name}`;
  return <li className={cn('collectible-card-cell', strip && 'is-strip')}>
    <button type="button" className={cn('collectible-card', `is-${row.rarity}`, !row.active && 'is-draft')} aria-label={`Editar ${row.name}`} aria-describedby={detailId} onClick={() => onEdit(row)}>
      <span className={cn('collectible-card-art', isKit(row) ? 'is-kit' : strip && 'is-strip')}><CardArt row={row} /></span>
      <strong className="collectible-card-name">{row.name}</strong>
      <span id={detailId} className="collectible-card-info">
        <span className="collectible-card-tags">
          <span className={`collectible-rarity collectible-rarity--${row.rarity}`}>{rarityName(row.rarity)}</span>
          <span className={cn('collectible-state', row.active ? 'is-published' : 'is-draft')}>{statusLabel[status]}</span>
        </span>
        <span className="collectible-card-slot">{isKit(row) ? piecesLabel(row.pieces) : slotLabel(row.type)}</span>
        <span className="collectible-card-price"><DigitalKeyIcon size={18} />{priceLabel(row.price)}</span>
        <CardBadges row={row} />
      </span>
    </button>
    <button type="button" className="collectible-card-toggle" aria-label={toggleLabel} title={publish ? 'Publicar' : 'Tirar da loja'} disabled={busy} onClick={() => onToggle(row)}>
      {publish ? <Eye size={18} aria-hidden="true" /> : <Archive size={18} aria-hidden="true" />}
    </button>
  </li>;
}

/** Primeiro cartão da grade: abre o cadastro. */
export function NewCollectibleCard({ label, onCreate }: { label: string; onCreate: () => void }) {
  return <li className="collectible-card-cell">
    <button type="button" className="collectible-card is-new" onClick={onCreate}>
      <Plus size={28} aria-hidden="true" />
      <strong>{label}</strong>
    </button>
  </li>;
}

/** Silhuetas enquanto a lista carrega. */
export function CollectibleSkeletons({ count = 8 }: { count?: number }) {
  return <>{Array.from({ length: count }, (_, index) => <li key={index} className="collectible-card-cell" aria-hidden="true"><span className="collectible-card is-skeleton"><i /><i /><i /></span></li>)}</>;
}
