import { Archive, Eye } from 'lucide-react';
import { AchievementIcon } from '@/components/ui/visuals/AchievementIcon';
import { DigitalKeyIcon } from '@/components/ui/visuals/DigitalKeyIcon';
import { keysText } from '@/components/sections/HomePage/Awards/albumModel';
import { cn } from '@/lib/utils';
import type { AdminAchievement } from '@/services/adminAchievements';
import { categoryName, previewArtwork, rarityName } from './adminAchievementsModel';

interface AchievementCardProps {
  row: AdminAchievement;
  busy: boolean;
  onEdit: (row: AdminAchievement) => void;
  onToggle: (row: AdminAchievement) => void;
}

const wonText = (count: number) => (count === 0 ? 'Ninguém ganhou ainda' : `${count.toLocaleString('pt-BR')} ${count === 1 ? 'aluno ganhou' : 'alunos ganharam'}`);

/** Cartão da conquista no padrão dos colecionáveis: abre a edição; ativar/desativar é o botão de ícone ao lado. */
export function AchievementCard({ row, busy, onEdit, onToggle }: AchievementCardProps) {
  const detailId = `achievement-card-${row.id}`;
  const action = row.active ? 'Desativar' : 'Ativar';
  return <li className="collectible-card-cell">
    <button type="button" className={cn('collectible-card', `is-${row.rarity}`, !row.active && 'is-draft')} aria-label={`Editar ${row.name}`} aria-describedby={detailId} onClick={() => onEdit(row)}>
      <span className="collectible-card-art achievement-card-art">
        <AchievementIcon slug={row.slug} icon={row.icon} artworkUrl={previewArtwork(row)} size={96} />
      </span>
      <strong className="collectible-card-name">{row.name}</strong>
      <span id={detailId} className="collectible-card-info">
        <span className="collectible-card-tags">
          <span className={`collectible-rarity collectible-rarity--${row.rarity}`}>{rarityName(row.rarity)}</span>
          <span className={cn('collectible-state', row.active ? 'is-published' : 'is-draft')}>{row.active ? 'Ativa' : 'Inativa'}</span>
        </span>
        <span className="collectible-card-slot">{categoryName(row.category)} · ordem {row.orderIndex}</span>
        <span className="achievement-card-rule">{row.ruleText}</span>
        <span className="collectible-card-price"><DigitalKeyIcon size={18} />{keysText(row.rewardPrestige)}</span>
        <span className="collectible-card-badges">
          {row.secret && <span className="collectible-badge">Secreta</span>}
          <span className="collectible-badge">{wonText(row.unlockedCount)}</span>
        </span>
      </span>
    </button>
    <button type="button" className="collectible-card-toggle" aria-label={`${action} ${row.name}`} title={action} disabled={busy} onClick={() => onToggle(row)}>
      {row.active ? <Archive size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
    </button>
  </li>;
}
