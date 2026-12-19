import type { MissionKind, MissionState } from './save';

/** Missions ka silsila: har set mein 3 missions. Teeno poore = multiplier barhta hai + Super Mystery Box. */
const POOL: Record<MissionKind, { text: (n: number) => string; targets: [number, number, number] }> = {
  coins: { text: (n) => `Collect ${n} coins`, targets: [60, 120, 220] },
  dist: { text: (n) => `Run ${n} metres`, targets: [1500, 3000, 5500] },
  jumps: { text: (n) => `Jump ${n} times`, targets: [20, 40, 70] },
  slides: { text: (n) => `Slide ${n} times`, targets: [15, 30, 50] },
  powers: { text: (n) => `Pick up ${n} power-ups`, targets: [2, 4, 6] },
};
const KINDS = Object.keys(POOL) as MissionKind[];

export function newMissionSet(setIndex: number): MissionState[] {
  const level = Math.min(2, Math.max(0, setIndex));
  const kinds = [...KINDS].sort(() => Math.random() - 0.5).slice(0, 3);
  return kinds.map((k) => ({ k, target: POOL[k].targets[level], progress: 0 }));
}

export function missionText(m: MissionState): string {
  return POOL[m.k].text(m.target);
}

/** pehla set poora = x2, doosra = x3, teesra = x4 (is se zyada nahi) */
export function multiplierFor(setsDone: number): number {
  return Math.min(4, 1 + Math.max(0, setsDone));
}

/** Super Mystery Box: hamesha coins, kabhi kabhi token bhi */
export function superBoxReward(): { coins: number; tokens: number; dia: number } {
  // v87: a finished mission set gives a 10 % chance of a diamond
  return { coins: 300 + Math.floor(Math.random() * 501), tokens: Math.random() < 0.35 ? 1 : 0, dia: Math.random() < 0.1 ? 1 : 0 };
}

/** 7 din ka login inaam */
export const DAILY_REWARDS: { coins: number; tokens: number; dia?: number }[] = [
  { coins: 50, tokens: 0 },
  { coins: 100, tokens: 0 },
  { coins: 150, tokens: 0 },
  { coins: 200, tokens: 0 },
  { coins: 250, tokens: 1 },
  { coins: 350, tokens: 0 },
  { coins: 600, tokens: 2, dia: 1 }, // 7wan din: bara inaam (+1 diamond, v87)
];
