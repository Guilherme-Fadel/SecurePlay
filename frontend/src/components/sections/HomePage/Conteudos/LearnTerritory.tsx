import type { CSSProperties } from 'react';
import { Lock } from 'lucide-react';
import { motion } from 'motion/react';
import { BrandCharacter } from '@/components/shared/BrandCharacter';
import { ModuloCard } from './ModuloCard';
import type { LearnTerritory, TerritoryIndex } from './learnMapModel';
import { useMovimentoReduzido } from '@/hooks/useMovimentoReduzido';

export const TERRITORY_PANEL_ID = 'lv-territory-panel';

interface LearnLevelsProps {
  territories: LearnTerritory[];
  selected: TerritoryIndex;
  onSelect: (index: TerritoryIndex) => void;
}

/** Segmentos Fácil/Médio/Difícil; cada um mostra o território no painel. */
export function LearnLevels({ territories, selected, onSelect }: LearnLevelsProps) {
  return (
    <div className="lv-seg" role="group" aria-label="Nível">
      {territories.map((territory) => (
        <button
          key={territory.index}
          type="button"
          aria-pressed={territory.index === selected}
          aria-controls={TERRITORY_PANEL_ID}
          onClick={() => onSelect(territory.index)}
        >
          <i aria-hidden="true" style={{ '--lv-dot': territory.color } as CSSProperties} />
          <span><b>{territory.level}</b><small>{territory.title}</small></span>
        </button>
      ))}
    </div>
  );
}

function doneLine(territory: LearnTerritory): string {
  const total = territory.modules.length;
  return `${territory.completedModules} de ${total} ${total === 1 ? 'módulo' : 'módulos'}`;
}

/** Nível inteiro ainda fechado: só o cabeçalho e quantos módulos esperam, sem a lista. */
const isWaiting = (territory: LearnTerritory) => territory.modules.every((item) => item.state === 'locked');

function LevelBody({ territory, waiting, onOpenModulo }: LearnTerritoryPanelProps & { waiting: boolean }) {
  const count = territory.modules.length;
  if (count === 0) return <p className="lv-level-wait">Ainda não há módulos neste nível.</p>;
  if (waiting) {
    return (
      <div className="lv-level-wait is-locked">
        <span className="lv-level-lock" aria-hidden="true"><Lock size={34} strokeWidth={2.4} /></span>
        <p>{count} {count === 1 ? 'módulo espera' : 'módulos esperam'} por você. Termine o nível anterior para abrir.</p>
      </div>
    );
  }
  return (
    <ul className="lv-mods" aria-label={`Módulos de ${territory.title}`}>
      {territory.modules.map((item) => (
        <li key={item.modulo.id}><ModuloCard item={item} onOpen={onOpenModulo} /></li>
      ))}
    </ul>
  );
}

interface LearnTerritoryPanelProps {
  territory: LearnTerritory;
  onOpenModulo: (moduloId: number) => void;
}

/**
 * Nível escolhido no seletor: cabeçalho curto (personagem, nome e quantos
 * módulos já foram feitos) e os módulos. Nível ainda todo bloqueado mostra
 * uma frase só, sem a lista.
 */
export function LearnTerritoryPanel({ territory, onOpenModulo }: LearnTerritoryPanelProps) {
  const reduceMotion = useMovimentoReduzido();
  const titleId = `lv-level-${territory.index}`;
  const waiting = territory.modules.length > 0 && isWaiting(territory);
  const count = territory.modules.length;
  return (
    <motion.section
      key={territory.index}
      id={TERRITORY_PANEL_ID}
      className={`lv-level${waiting ? ' is-waiting' : ''}`}
      aria-labelledby={titleId}
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
    >
      <header className="lv-level-head">
        <BrandCharacter className="lv-level-art" body={territory.color} face={territory.face} expression={waiting ? 'sleepy' : 'open'} />
        <div className="lv-level-copy">
          <h2 id={titleId} className="lv-display">{territory.title}</h2>
        </div>
        {count > 0 && !waiting && <p className="lv-level-count">{doneLine(territory)}</p>}
      </header>
      <LevelBody territory={territory} waiting={waiting} onOpenModulo={onOpenModulo} />
    </motion.section>
  );
}
