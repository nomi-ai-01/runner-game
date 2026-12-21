export type RideId = 'hoverboard' | 'bike';
export type GraphicsQuality = 'low' | 'medium' | 'high';
export type MissionKind = 'coins' | 'dist' | 'jumps' | 'slides' | 'powers';
export interface MissionState { k: MissionKind; target: number; progress: number }
const MISSION_KINDS: MissionKind[] = ['coins', 'dist', 'jumps', 'slides', 'powers'];

import { newQuests, type Quests } from './quests';
import { CHARACTERS } from './player';
import { BOARDS } from './boards';
import { BIKES } from './bikes';
import { DOG_SKINS } from './dogSkins';

export interface SaveData {
  boost: string;
  offerDay: string;
  x2Run: boolean;
  quests: Quests;
  best: number;
  coins: number;
  char?: string;
  charV?: number;
  tokens: number;
  ownedRides: RideId[];
  equippedRide: RideId | null;
  ownedBoards: string[]; // hoverboards bought with gold (see boards.ts)
  board: string; // the hoverboard that is ridden ('' = none bought yet)
  ownedBikes: string[]; // v62: motorbikes bought with gold (see bikes.ts)
  bike: string; // the motorbike that is ridden
  soundEnabled: boolean;
  musicEnabled: boolean;
  quality: GraphicsQuality;
  tutorialSeen: boolean;
  language: 'en' | 'ur';
  controls: 'swipe' | 'tap';
  missionDate: string;
  missionProgress: number;
  missionClaimed: boolean;
  missions: MissionState[]; // maujooda set ke 3 missions
  missionSet: number; // kitne sets poore hue (multiplier isi se)
  unlockedChars: string[];
  loginDate: string; // aakhri baar inaam kis din liya
  loginDay: number; // agla inaam kaun se din ka (0-6)
  diamonds: number; // v85: the rarest currency: opens the New City map
  ownedMaps: string[]; // v85: maps opened with diamonds ('karachi' is always there)
  map: string; // v85: the map that is played ('karachi' | 'city')
  ownedDogs: string[]; // v150: dog skins bought with gold (see dogSkins.ts); 'terrier' is free
  dog: string; // the dog skin that chases the runner
  pendingSet: { coins: number; tokens: number; dia: number } | null; // v98: finished mission-set reward waiting for its CLAIM button
}
const KEY = 'karachi-dash-3d-save';
const DEFAULTS: SaveData = {
  boost: '', offerDay: '', x2Run: false, quests: newQuests(), best: 0, coins: 0, tokens: 0, ownedRides: [], equippedRide: null, ownedBoards: [], board: '', ownedBikes: [], bike: '',
  soundEnabled: true, musicEnabled: true, quality: 'medium',
  tutorialSeen: false, language: 'en', controls: 'swipe', missionDate: '', missionProgress: 0, missionClaimed: false,
  missions: [], missionSet: 0, unlockedChars: ['sumilee', 'ember'], loginDate: '', loginDay: 0, diamonds: 0, ownedMaps: [], map: 'karachi', ownedDogs: ['terrier'], dog: 'terrier', pendingSet: null,
};

// v174: owner test mode. ON only when the file .env.local holds VITE_OWNER=1 (keep that file private, never use it for the Play Store build)
const OWNER = import.meta.env.VITE_OWNER === '1';
function ownerUnlock(d: SaveData): SaveData {
  if (!OWNER) return d;
  return {
    ...d, coins: 9999999, tokens: 99999, diamonds: 99999,
    unlockedChars: CHARACTERS.map((c) => c.id), ownedMaps: ['city'], ownedDogs: DOG_SKINS.map((x) => x.id),
    ownedBoards: BOARDS.map((x) => x.id), ownedBikes: BIKES.map((x) => x.id), ownedRides: ['hoverboard', 'bike'],
  };
}
export function loadSave(): SaveData {
  return ownerUnlock(readSave());
}
function readSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      const rawOwned: unknown[] = Array.isArray(d.ownedRides) ? d.ownedRides : [];
      const owned: RideId[] = rawOwned.filter((v): v is RideId => v === 'hoverboard' || v === 'bike');
      const equipped = d.equippedRide === 'hoverboard' || d.equippedRide === 'bike' ? d.equippedRide : null;
      const quality = d.quality === 'low' || d.quality === 'high' ? d.quality : 'medium';
      return {
        quests: { ...newQuests(), ...(d.quests && typeof d.quests === 'object' ? d.quests : {}) },
        boost: ['magnet', 'jetpack', 'sneakers', 'double', 'shield'].includes(d.boost) ? d.boost : '',
        offerDay: typeof d.offerDay === 'string' ? d.offerDay : '',
        x2Run: d.x2Run === true,
        best: Number(d.best) || 0,
        coins: Number(d.coins) || 0,
        char: typeof d.char === 'string' ? d.char : undefined,
        charV: typeof d.charV === 'number' ? d.charV : undefined,
        tokens: Math.max(0, Number(d.tokens) || 0),
        ownedRides: [...new Set<RideId>(owned)],
        equippedRide: equipped && owned.includes(equipped) ? equipped : null,
        ownedBoards: Array.isArray(d.ownedBoards) ? [...new Set<string>(d.ownedBoards.filter((v: unknown) => typeof v === 'string'))] : [],
        board: typeof d.board === 'string' ? d.board : '',
        ownedBikes: Array.isArray(d.ownedBikes) ? [...new Set<string>(d.ownedBikes.filter((v: unknown) => typeof v === 'string'))] : [],
        bike: typeof d.bike === 'string' ? d.bike : '',
        soundEnabled: d.soundEnabled !== false,
        musicEnabled: d.musicEnabled !== false,
        quality,
        language: d.language === 'ur' ? 'ur' : 'en',
        controls: d.controls === 'tap' ? 'tap' : 'swipe',
        tutorialSeen: d.tutorialSeen === true,
        missionDate: typeof d.missionDate === 'string' ? d.missionDate : '',
        missionProgress: Math.max(0, Number(d.missionProgress) || 0),
        missionClaimed: d.missionClaimed === true,
        missions: Array.isArray(d.missions)
          ? d.missions
              .filter((m: any) => m && MISSION_KINDS.includes(m.k) && Number(m.target) > 0)
              .slice(0, 3)
              .map((m: any) => ({ k: m.k as MissionKind, target: Number(m.target), progress: Math.max(0, Number(m.progress) || 0) }))
          : [],
        missionSet: Math.max(0, Math.floor(Number(d.missionSet) || 0)),
        unlockedChars: Array.isArray(d.unlockedChars) ? [...new Set<string>(['sumilee', 'ember', ...d.unlockedChars.filter((v: unknown) => typeof v === 'string')])] : ['sumilee', 'ember'],
        loginDate: typeof d.loginDate === 'string' ? d.loginDate : '',
        loginDay: Math.max(0, Math.min(6, Math.floor(Number(d.loginDay) || 0))),
        diamonds: Math.max(0, Math.floor(Number(d.diamonds) || 0)),
        ownedMaps: Array.isArray(d.ownedMaps) ? [...new Set<string>(d.ownedMaps.filter((v: unknown) => v === 'city'))] : [],
        pendingSet: d.pendingSet && typeof d.pendingSet === 'object' ? { coins: Math.max(0, Math.floor(Number(d.pendingSet.coins) || 0)), tokens: Math.max(0, Math.floor(Number(d.pendingSet.tokens) || 0)), dia: Math.max(0, Math.floor(Number(d.pendingSet.dia) || 0)) } : null,
        ownedDogs: [...new Set<string>(['terrier', ...(Array.isArray(d.ownedDogs) ? d.ownedDogs.filter((v: unknown) => typeof v === 'string') : [])])],
        dog: typeof d.dog === 'string' ? d.dog : 'terrier',
        map: d.map === 'city' && Array.isArray(d.ownedMaps) && d.ownedMaps.includes('city') ? 'city' : 'karachi',
      };
    }
  } catch { /* ignore corrupt/old saves */ }
  return { ...DEFAULTS, quests: newQuests(), ownedRides: [...DEFAULTS.ownedRides], ownedBoards: [], missions: [], unlockedChars: ['sumilee', 'ember'], ownedMaps: [], ownedDogs: ['terrier'] };
}

/** Erase coins, unlocks and records; the player's settings stay. */
export function resetProgress(d: SaveData) {
  const { soundEnabled, musicEnabled, quality, language, controls } = d;
  writeSave({ ...DEFAULTS, quests: newQuests(), ownedRides: [], ownedBoards: [], missions: [], unlockedChars: ['sumilee', 'ember'], ownedMaps: [], ownedDogs: ['terrier'], soundEnabled, musicEnabled, quality, language, controls });
}

export function writeSave(d: SaveData) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage may be unavailable */ }
}

/** Character ids changed in v22 (English names) and K-Star was removed: carry an old save over. Returns true when the save was changed. */
const RENAMED_CHARS: Record<string, string> = { hamza: 'ember', rafay: 'marble', bilal: 'cobalt', hoorain: 'coral', zoya: 'maple', mahira: 'lagoon', obsidian: 'sumilee' };
export function migrateChars(d: SaveData, validIds: string[]): boolean {
  const before = JSON.stringify([d.char, d.charV, d.coins, d.unlockedChars]);
  if ((d.charV ?? 0) < 5) {
    if (d.unlockedChars.includes('kstar')) d.coins += 600; // K-Star was bought for 600 coins: refunded
    d.unlockedChars = [...new Set(['ember', ...d.unlockedChars.map((id) => RENAMED_CHARS[id] ?? id).filter((id) => validIds.includes(id))])];
    const was = d.char ?? 'ember';
    d.char = (d.charV ?? 0) < 4 ? 'ember' : RENAMED_CHARS[was] ?? was; // saves older than v4 always started with the default hero
    d.charV = 5;
  }
  // v147: Obsidian was replaced by Sumilee. The rename runs for every save (not only old ones), so nobody ends up on a missing hero.
  d.unlockedChars = [...new Set(d.unlockedChars.map((id) => RENAMED_CHARS[id] ?? id))];
  if (d.char) d.char = RENAMED_CHARS[d.char] ?? d.char;
  if (d.charV !== 6) { d.char = 'sumilee'; d.charV = 6; } // Sumilee is the new first / default hero: equip her once, the player can switch back
  if (d.unlockedChars.includes('lagoon') && !validIds.includes('lagoon')) { // v62: Lagoon was replaced by Cotton (same kind of hero)
    d.unlockedChars = d.unlockedChars.filter((id) => id !== 'lagoon');
    if (validIds.includes('cotton') && !d.unlockedChars.includes('cotton')) d.unlockedChars.push('cotton');
  }
  d.unlockedChars = d.unlockedChars.filter((id) => validIds.includes(id));
  if (d.char === 'lagoon') d.char = validIds.includes('cotton') ? 'cotton' : 'sumilee';
  for (const free of ['ember', 'sumilee']) if (!d.unlockedChars.includes(free)) d.unlockedChars.push(free); // the free heroes are always owned
  if (!d.unlockedChars.includes(d.char ?? 'sumilee') || !validIds.includes(d.char ?? 'sumilee')) d.char = 'sumilee';
  return JSON.stringify([d.char, d.charV, d.coins, d.unlockedChars]) !== before;
}

/** Hoverboards are bought one by one (gold). A hoverboard bought before that keeps one board; unknown ids are dropped. Returns true when the save was changed. */
export function migrateBoards(d: SaveData, validIds: string[]): boolean {
  const before = JSON.stringify([d.ownedBoards, d.board, d.ownedRides, d.equippedRide]);
  d.ownedBoards = [...new Set(d.ownedBoards)].filter((id) => validIds.includes(id));
  if (d.ownedRides.includes('hoverboard') && d.ownedBoards.length === 0 && validIds.length) d.ownedBoards = [validIds[0]];
  if (d.ownedBoards.length && !d.ownedRides.includes('hoverboard')) d.ownedRides.push('hoverboard');
  if (!d.ownedBoards.includes(d.board)) d.board = d.ownedBoards[0] ?? '';
  if (d.equippedRide === 'hoverboard' && d.ownedBoards.length === 0) d.equippedRide = null;
  return JSON.stringify([d.ownedBoards, d.board, d.ownedRides, d.equippedRide]) !== before;
}

/** v62: bikes are bought one by one (gold). A bike bought before that is the Retro Bike; unknown ids are dropped. Returns true when the save changed. */
export function migrateBikes(d: SaveData, validIds: string[]): boolean {
  const before = JSON.stringify([d.ownedBikes, d.bike, d.ownedRides, d.equippedRide]);
  d.ownedBikes = d.ownedBikes.filter((id) => validIds.includes(id));
  d.ownedRides = d.ownedRides.filter((r) => r !== 'bike'); // v136: no bikes any more
  if (d.ownedRides.includes('bike') && d.ownedBikes.length === 0 && validIds.length) d.ownedBikes = [validIds[0]];
  if (d.ownedBikes.length && !d.ownedRides.includes('bike')) d.ownedRides.push('bike');
  if (!d.ownedBikes.includes(d.bike)) d.bike = d.ownedBikes[0] ?? '';
  if (d.equippedRide === 'bike' && d.ownedBikes.length === 0) d.equippedRide = null;
  return JSON.stringify([d.ownedBikes, d.bike, d.ownedRides, d.equippedRide]) !== before;
}
