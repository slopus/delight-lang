import type { EffectName } from '../effects.ts';

// What a game is made of. Times are in seconds and distances in metres.

export type Deed =
  | { do: 'damage' | 'heal'; amount: number }
  | { do: 'give'; effect: EffectName; seconds: number }
  | { do: 'cleanse' }
  | { do: 'push' | 'pull'; metres: number };

export const damage = (amount: number): Deed => ({ do: 'damage', amount });
export const heal = (amount: number): Deed => ({ do: 'heal', amount });
export const give = (effect: EffectName, seconds: number): Deed => ({ do: 'give', effect, seconds });
export const cleanse: Deed = { do: 'cleanse' };
export const push = (metres: number): Deed => ({ do: 'push', metres });
export const pull = (metres: number): Deed => ({ do: 'pull', metres });

export type Reach =
  | { how: 'throw'; what: string; metres: number; speed: number; width?: number }
  | { how: 'lob'; what: string; metres: number; lands: number }
  | { how: 'swing' | 'send'; what: string; metres: number }
  | { how: 'dash'; metres: number; seconds: number }
  | { how: 'choose a friend'; metres: number };

export interface Around {
  within: number;
  does: Deed[];
}

export interface Ability {
  name: string;
  cooldown: number;
  windsUp?: number;
  standsStill?: boolean;
  reach?: Reach;
  /** What happens to the enemies it hits or passes. */
  hit?: { who: 'first' | 'every'; does: Deed[] };
  /** Around the hero, or around where something lobbed lands. */
  enemies?: Around;
  youAndFriends?: Around;
  you?: Deed[];
  friend?: Deed[];
  /** Stays where the hero is, or where something lobbed lands. */
  puts?: { what: string; seconds: number; every: number; enemies?: Around; youAndFriends?: Around };
  starts: 'at once' | 'a moment later';
  /** Whose screen is right about a hit. */
  screen?: 'yours' | 'theirs';
}

export interface HeroSheet {
  name: string;
  says: string;
  health: number;
  speed: number;
  abilities: Ability[];
}

export interface Effect {
  good: boolean;
  everySecond?: { damage?: number; heal?: number };
  /** Percent more, or less when negative. */
  speed?: number;
  damageDealt?: number;
  damageTaken?: number;
  noDamage?: boolean;
  noMoving?: boolean;
  noAbilities?: boolean;
  shield?: number;
  seen?: 'always' | 'never';
  endsOnAbility?: boolean;
  endsOnDamage?: boolean;
  again: 'longer time' | 'starts over' | 'nothing' | { addsUpTo: number };
}

export interface Mode {
  name: string;
  says: string;
  /** Held by standing near it, or carried home. */
  take: { how: 'stand'; thing: string; within: number; seconds: number } | { how: 'carry'; thing: string; carrierHas: EffectName; goesBackAfter: number };
  /** For each one held, every second, or for each one brought home. */
  points: number;
  pointsToWin: number;
  roundsToWin: number;
  timeLimit: number;
  comesBackAfter: number;
  comesBackWith: Deed[];
}

export interface GameMap {
  name: string;
  says: string;
  rows: string[];
}

export interface Pickup {
  letter: string;
  does: Deed[];
  again: number;
}
