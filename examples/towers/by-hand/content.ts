// What a tower defense game is made of. Times are seconds and lengths are squares.

export type DamageKind = 'light' | 'fire' | 'sound' | 'cold' | 'iron';

export interface Damage {
  amount: number;
  kind: DamageKind;
}

export interface Effect {
  slows?: number;
  stops?: boolean;
  burns?: Damage;
  lasts: number;
  layers: number;
}

export type Hits =
  | { shape: 'one' }
  | { shape: 'around'; radius: number }
  | { shape: 'reach' }
  | { shape: 'line' }
  | { shape: 'chain'; count: number; jump: number };

export type Aim = 'first' | 'last' | 'strongest' | 'nearest' | 'random';

export interface TowerStats {
  reach: number;
  every: number;
  hits: Hits;
  aim: Aim;
  damage?: Damage;
  leaves?: { effect: EffectName; chance?: { hits: number; of: number } };
  ignoresArmour?: boolean;
  onlyGround?: boolean;
}

export interface Upgrade {
  name: string;
  cost: number;
  changes: Partial<TowerStats>;
  upgrades?: Upgrade[];
}

export interface Tower {
  name: string;
  about: string;
  cost: number;
  stats: TowerStats;
  upgrades: Upgrade[];
  picture: string;
  sound: string;
}

export interface Enemy {
  name: string;
  about: string;
  boss?: boolean;
  health: number;
  armour?: number;
  speed: number;
  /** Percent added to damage of a kind: -100 is immune. */
  against?: Partial<Record<DamageKind, number>>;
  flies?: boolean;
  hidesUntil?: TowerName[];
  steady?: boolean;
  splits?: { into: EnemyName; count: number };
  calls?: { enemy: EnemyName; count: number; every: number };
  heals?: { radius: number; health: number; every: number };
  pays: number;
  lives?: number;
  picture: string;
  sound?: string;
}

export interface Ability {
  name: string;
  about: string;
  ready: number;
  /** Everything on the map when there is no radius. */
  radius?: number;
  damage?: Damage;
  leaves?: EffectName;
  faster?: { times: number; for: number };
}

export interface Group {
  enemy: EnemyName;
  from: string;
  /** When each comes in, in seconds from the start of the wave. */
  at: number[];
}

export interface Wave {
  name: string;
  lasts: number;
  groups: Group[];
}

export interface Level {
  name: string;
  map: string;
  money: number;
  towers: TowerName[];
  waves: Wave[];
}

export interface Difficulty {
  health: number;
  pay: number;
  lives: number;
}

export type EffectName = 'chill' | 'frost' | 'burning' | 'daze' | 'frozen';
export type TowerName = 'lamp' | 'mirror' | 'searchlight' | 'bell' | 'iceHouse' | 'harpoon' | 'firePot';
export type EnemyName =
  | 'wisp'
  | 'skimmer'
  | 'barnacle'
  | 'gullShade'
  | 'murk'
  | 'drifter'
  | 'lurker'
  | 'hush'
  | 'barge'
  | 'undertow';
export type AbilityName = 'flare' | 'coldSnap' | 'allHands';
export type DifficultyName = 'calm' | 'rough' | 'wild';
