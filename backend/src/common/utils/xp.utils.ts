const XP_PER_LEVEL = 1000;

export function calcLevel(totalPoints: number): number {
  return Math.floor(totalPoints / XP_PER_LEVEL);
}

export function calcXpToNextLevel(totalPoints: number): number {
  return XP_PER_LEVEL - (totalPoints % XP_PER_LEVEL);
}

/** Menor XP total que já dá o nível pedido (inverso de `calcLevel`). */
export function xpForLevel(level: number): number {
  return Math.max(0, level) * XP_PER_LEVEL;
}
