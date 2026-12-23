import type { Ability, AbilityName, Difficulty, DifficultyName, Effect, EffectName } from './content.ts';

export const TITLE = 'Keep the Light';
export const WORDS = { money: 'oil', lives: 'flames' };

export const RULES = {
  firstWave: 15,
  betweenWaves: 10,
  waveMoney: 30,
  interest: { percent: 5, most: 40 },
  earlyMoney: 2,
  sellPercent: 70,
  clearCost: 50,
};

/** Stars by the percent of lives that must be left. */
export const STARS = [
  { stars: 1, lives: 0 },
  { stars: 2, lives: 60 },
  { stars: 3, lives: 90 },
];

export const DIFFICULTIES: Record<DifficultyName, Difficulty> = {
  calm: { health: 75, pay: 100, lives: 20 },
  rough: { health: 100, pay: 100, lives: 20 },
  wild: { health: 140, pay: 80, lives: 10 },
};

export const EFFECTS: Record<EffectName, Effect> = {
  chill: { slows: 35, lasts: 2, layers: 1 },
  frost: { slows: 20, lasts: 3, layers: 3 },
  burning: { burns: { amount: 4, kind: 'fire' }, lasts: 4, layers: 5 },
  daze: { stops: true, lasts: 0.8, layers: 1 },
  frozen: { stops: true, lasts: 4, layers: 1 },
};

export const ABILITIES: Record<AbilityName, Ability> = {
  flare: {
    name: 'Flare',
    about: 'One bright moment, where you need it.',
    ready: 40,
    radius: 1.5,
    damage: { amount: 90, kind: 'light' },
  },
  coldSnap: {
    name: 'Cold Snap',
    about: 'The harbour holds its breath.',
    ready: 75,
    leaves: 'frozen',
  },
  allHands: {
    name: 'All Hands',
    about: 'Everyone out of bed.',
    ready: 60,
    faster: { times: 2, for: 8 },
  },
};

export const SOUNDS = {
  waveBegins: 'foghorn',
  lifeLost: 'flame-goes-out',
  won: 'gulls-at-dawn',
  lost: 'dark-water',
};

/** Upgrades that look different from their tower. */
export const UPGRADE_PICTURES: Record<string, string> = {
  'Great Lamp': 'great-lamp',
  'Storm Lamp': 'storm-lamp',
  'Great Bell': 'church-bell',
  Whaler: 'whaler',
};
