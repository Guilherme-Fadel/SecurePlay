import { useState, type CSSProperties } from 'react';
import { LockKeyhole } from './world/GameIcons';
import { spendsToken, type GameCardData } from './games';
import { deckToneFor } from './gameDeckTheme';
import { cardNumber, poseTransform, type CardPose } from './gameDeckLayout';
import { rotuloDoNivel } from '@/lib/nivelJogo';

interface GameDeckFaceProps {
  game: GameCardData;
  index: number;
  total: number;
}

/** Selos do pé da carta: nível do aluno (do servidor) e "Não usa ficha". */
function footNotes(game: GameCardData): string[] {
  if (game.status === 'SOON') return ['Em breve'];
  const notes = game.nivel ? [rotuloDoNivel(game.nivel.nivel)] : [];
  return spendsToken(game) ? notes : [...notes, 'Não usa ficha'];
}

/** Frente da carta: faixa colorida por slug, XP, arte pixel, tag, número e texto. */
export function GameDeckFace({ game, index, total }: GameDeckFaceProps) {
  const [artFailed, setArtFailed] = useState(false);
  const showArt = Boolean(game.image) && !artFailed;
  const notes = footNotes(game);
  return (
    <div className="dk-face" data-tone={deckToneFor(game.id)}>
      <div className="dk-frame">
        <div className="dk-band">
          <h3 className="dk-display">{game.title}</h3>
          <span className="dk-gem">{game.xp}<small> XP</small></span>
        </div>
        <div className="dk-window">
          {showArt ? (
            <img
              src={game.image}
              alt=""
              width={126}
              height={126}
              draggable={false}
              onError={() => setArtFailed(true)}
            />
          ) : (
            <span className="dk-art-fallback" aria-hidden="true">{game.tag}</span>
          )}
          {game.status === 'SOON' && (
            <span className="dk-soon"><LockKeyhole size={18} aria-hidden="true" />Em breve</span>
          )}
        </div>
        <p className="dk-type"><span>{game.tag}</span><span>{cardNumber(index, total)}</span></p>
        <p className="dk-text">{game.description}</p>
        {notes.length > 0 && <p className="dk-foot">{notes.map((note) => <span key={note}>{note}</span>)}</p>}
      </div>
      <span className="dk-holo" aria-hidden="true" />
    </div>
  );
}

interface GameDeckSlotProps {
  game: GameCardData;
  index: number;
  total: number;
  pose: CardPose;
  front: boolean;
  dealClass: string | null;
  launching: boolean;
  onPick: (index: number) => void;
}

/** Posição da carta na mão. Cartas de trás viram botões "Trazer … para frente". */
export function GameDeckSlot({ game, index, total, pose, front, dealClass, launching, onPick }: GameDeckSlotProps) {
  const classes = ['dk-slot'];
  if (front) classes.push('is-front');
  if (front && launching) classes.push('is-launching');
  if (pose.hidden) classes.push('is-hidden');
  if (dealClass) classes.push(dealClass);
  const style: CSSProperties = {
    transform: poseTransform(pose),
    zIndex: pose.z,
    animationDelay: dealClass ? `${Math.min(index * 0.12, 0.72)}s` : undefined,
  };
  return (
    <div className={classes.join(' ')} style={style}>
      <div className="dk-tilt" aria-hidden={front ? undefined : true}>
        <GameDeckFace game={game} index={index} total={total} />
      </div>
      {!front && !pose.hidden && (
        <button
          type="button"
          className="dk-pick"
          aria-label={`Trazer ${game.title} para frente`}
          disabled={launching}
          onClick={() => onPick(index)}
        />
      )}
    </div>
  );
}
