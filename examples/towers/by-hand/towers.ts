import type { Tower, TowerName } from './content.ts';

export const TOWERS: Record<TowerName, Tower> = {
  lamp: {
    name: 'Lamp',
    about: 'A small, steady light.',
    cost: 60,
    stats: { reach: 3, every: 0.6, hits: { shape: 'one' }, aim: 'first', damage: { amount: 9, kind: 'light' } },
    upgrades: [
      {
        name: 'Bright Lamp',
        cost: 60,
        changes: { damage: { amount: 17, kind: 'light' } },
        upgrades: [{ name: 'Great Lamp', cost: 140, changes: { reach: 4, damage: { amount: 42, kind: 'light' } } }],
      },
      {
        name: 'Quick Lamp',
        cost: 70,
        changes: { every: 0.3 },
        upgrades: [
          {
            name: 'Storm Lamp',
            cost: 150,
            changes: { every: 0.2, damage: { amount: 13, kind: 'light' }, leaves: { effect: 'burning' } },
          },
        ],
      },
    ],
    picture: 'brass-lamp',
    sound: 'soft-tick',
  },
  mirror: {
    name: 'Mirror',
    about: 'One ray, many corners.',
    cost: 130,
    stats: {
      reach: 3,
      every: 1.4,
      hits: { shape: 'chain', count: 3, jump: 2 },
      aim: 'first',
      damage: { amount: 20, kind: 'light' },
    },
    upgrades: [
      { name: 'Mirror Hall', cost: 160, changes: { hits: { shape: 'chain', count: 6, jump: 2 } } },
      {
        name: 'Burning Glass',
        cost: 150,
        changes: { damage: { amount: 30, kind: 'light' }, leaves: { effect: 'burning' } },
      },
    ],
    picture: 'standing-mirror',
    sound: 'glass-ring',
  },
  searchlight: {
    name: 'Searchlight',
    about: 'Shows what hides, and scorches everything on the way.',
    cost: 180,
    stats: {
      reach: 4.5,
      every: 0.5,
      hits: { shape: 'line' },
      aim: 'strongest',
      damage: { amount: 9, kind: 'light' },
    },
    upgrades: [
      { name: 'Double Beam', cost: 190, changes: { damage: { amount: 19, kind: 'light' } } },
      { name: 'Wide Eye', cost: 140, changes: { reach: 6.5 } },
    ],
    picture: 'searchlight',
    sound: 'hum',
  },
  bell: {
    name: 'Bell',
    about: 'Shakes everything near the one it is rung for.',
    cost: 90,
    stats: {
      reach: 2.5,
      every: 1.5,
      hits: { shape: 'around', radius: 1 },
      aim: 'first',
      damage: { amount: 16, kind: 'sound' },
      onlyGround: true,
    },
    upgrades: [
      {
        name: 'Great Bell',
        cost: 110,
        changes: { hits: { shape: 'around', radius: 1.5 }, damage: { amount: 30, kind: 'sound' } },
      },
      {
        name: 'Alarm Bell',
        cost: 100,
        changes: { leaves: { effect: 'daze', chance: { hits: 1, of: 3 } } },
      },
    ],
    picture: 'ship-bell',
    sound: 'bell',
  },
  iceHouse: {
    name: 'Ice House',
    about: 'Leave the door open, and the street slows down.',
    cost: 80,
    stats: {
      reach: 2,
      every: 1,
      hits: { shape: 'reach' },
      aim: 'first',
      damage: { amount: 3, kind: 'cold' },
      leaves: { effect: 'chill' },
    },
    upgrades: [
      { name: 'Deep Cellar', cost: 90, changes: { reach: 2.5, leaves: { effect: 'frost' } } },
      { name: 'Hail', cost: 110, changes: { damage: { amount: 14, kind: 'cold' } } },
    ],
    picture: 'ice-house',
    sound: 'cold-breath',
  },
  harpoon: {
    name: 'Harpoon',
    about: 'Slow, heavy, and it does not care about shells.',
    cost: 120,
    stats: {
      reach: 4,
      every: 2.5,
      hits: { shape: 'one' },
      aim: 'strongest',
      damage: { amount: 60, kind: 'iron' },
      ignoresArmour: true,
    },
    upgrades: [
      {
        name: 'Long Harpoon',
        cost: 100,
        changes: { reach: 6 },
        upgrades: [{ name: 'Whaler', cost: 220, changes: { damage: { amount: 170, kind: 'iron' } } }],
      },
      { name: 'Hooks', cost: 130, changes: { hits: { shape: 'chain', count: 3, jump: 1.5 } } },
    ],
    picture: 'harpoon-gun',
    sound: 'winch',
  },
  firePot: {
    name: 'Fire Pot',
    about: 'Hot oil. Every splash makes it worse.',
    cost: 110,
    stats: {
      reach: 2.5,
      every: 1.2,
      hits: { shape: 'around', radius: 0.8 },
      aim: 'random',
      damage: { amount: 5, kind: 'fire' },
      leaves: { effect: 'burning' },
      onlyGround: true,
    },
    upgrades: [
      { name: 'Oil Cannon', cost: 130, changes: { reach: 4 } },
      {
        name: 'Bonfire',
        cost: 150,
        changes: { hits: { shape: 'around', radius: 1.4 }, damage: { amount: 14, kind: 'fire' } },
      },
    ],
    picture: 'fire-pot',
    sound: 'splash-and-roar',
  },
};
