import { DigitalKeyIcon } from '@/components/ui/visuals/DigitalKeyIcon';
import { AlbumArt } from '@/components/sections/HomePage/Awards/AlbumSticker';
import { collectionMeta, RARITY_LABELS, remainingText, rewardText, stickerLabel, stickerState, type AlbumSticker } from '@/components/sections/HomePage/Awards/albumModel';
import { FormSection } from '@/components/admin/collectibles/FormSection';
import type { AchievementNode } from '@/services/achievements';
import '@/styles/album.css';

function sticker(node: AchievementNode): AlbumSticker {
  return {
    node,
    number: 1,
    state: stickerState(node),
    collectionLabel: collectionMeta(node.category).label,
    percent: node.progressPercent,
    remaining: node.target === null ? null : Math.max(0, node.target - node.progress),
  };
}

/** Espaço da figurinha como no álbum, sem o botão (a prévia não abre o detalhe). */
function Slot({ entry, caption }: { entry: AlbumSticker; caption: string }) {
  return <li className={`al-slot is-${entry.state}`}>
    <div className="al-slot-button">
      <span className="al-box"><AlbumArt sticker={entry} /></span>
      <span className="al-slot-name">{stickerLabel(entry)}</span>
      {entry.state === 'next' && <>
        <span className="al-bar al-bar--slot" aria-hidden="true"><span style={{ width: `${entry.percent}%` }} /></span>
        <span className="al-slot-left">{remainingText(entry.remaining)}</span>
      </>}
      <span className="achievement-preview-caption">{caption}</span>
    </div>
  </li>;
}

/**
 * Prévia da figurinha como o aluno vê no álbum: colada, a caminho e o detalhe aberto. Usa os mesmos componentes e o
 * mesmo CSS do álbum; secreta aparece como "Segredo" para quem ainda não ganhou.
 */
export function AchievementPreview({ won, next }: { won: AchievementNode; next: AchievementNode }) {
  const stuck = sticker(won);
  const progress = sticker(next);
  const node = won;
  return <FormSection title="Prévia como o aluno vê" help="Mostra a figurinha no álbum: colada (quem ganhou) e a caminho (com progresso de exemplo), além do detalhe aberto.">
    <div className="album-v achievement-preview">
      <ul className="al-slots achievement-preview-slots">
        <Slot entry={stuck} caption="Colada" />
        <Slot entry={progress} caption={progress.state === 'secret' ? 'Secreta, a caminho' : 'A caminho'} />
      </ul>
      <div className="al-detail achievement-preview-detail">
        <div className="al-detail-art is-stuck"><AlbumArt sticker={stuck} size={120} /></div>
        <div className="al-detail-top">
          <span className="al-meta">#01 · {stuck.collectionLabel}</span>
          <span className={`al-rarity is-${node.rarity}`}>{RARITY_LABELS[node.rarity] ?? node.rarity}</span>
        </div>
        <h3 className="al-display al-detail-title">{node.name}</h3>
        <p className="al-detail-text">{node.description}</p>
        <p className="al-detail-reward"><DigitalKeyIcon size={28} />{rewardText(stuck)}</p>
      </div>
    </div>
  </FormSection>;
}
