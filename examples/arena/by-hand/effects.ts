import type { Effect } from './engine/content.ts';

export const effects = {
  Burning: { good: false, everySecond: { damage: 4 }, again: { addsUpTo: 3 } },
  Chilled: { good: false, speed: -30, again: 'longer time' },
  Tangled: { good: false, noMoving: true, again: 'longer time' },
  Dazed: { good: false, noMoving: true, noAbilities: true, again: 'nothing' },
  Lit: { good: false, seen: 'always', damageTaken: 15, again: 'longer time' },
  Laden: { good: false, seen: 'always', speed: -15, again: 'nothing' },
  Quick: { good: true, speed: 30, again: 'longer time' },
  Mending: { good: true, everySecond: { heal: 6 }, again: 'starts over' },
  Stirred: { good: true, damageDealt: 20, again: 'longer time' },
  Sheltered: { good: true, shield: 60, again: 'starts over' },
  Hidden: { good: true, seen: 'never', endsOnAbility: true, endsOnDamage: true, again: 'longer time' },
  Fresh: { good: true, noDamage: true, endsOnAbility: true, again: 'longer time' },
} satisfies Record<string, Effect>;

export type EffectName = keyof typeof effects;
