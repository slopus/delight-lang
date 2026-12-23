import { burr, wetWings } from './cards.ts';
import { enemy } from './engine/fight.ts';
import { add, apply, call, deal, gain, heal } from './engine/rules.ts';

export const paperWasp = enemy({
  name: 'Paper Wasp',
  health: [13, 17],
  first: 'Circle',
  moves: {
    Circle: { does: [gain(4, 'guard'), gain(1, 'Fury')], next: 'Jab' },
    Jab: { does: [deal(6)], next: [['Jab', 60], 'Circle'] },
  },
});

export const miteCloud = enemy({
  name: 'Mite Cloud',
  health: [9, 12],
  first: [['Bite', 50], 'Itch'],
  moves: {
    Bite: { does: [deal(2, { times: 3 })], next: 'Itch' },
    Itch: { does: [apply(2, 'Sticky')], next: 'Bite' },
  },
});

export const robberBee = enemy({
  name: 'Robber Bee',
  health: [20, 24],
  first: 'Raid',
  moves: {
    Raid: { does: [deal(7)], next: [['Raid', 40], 'Feast'] },
    Feast: { does: [heal(5), gain(5, 'guard')], next: 'Raid' },
  },
});

export const shrike = enemy({
  name: 'Shrike',
  health: [24, 28],
  first: 'Scatter Thorns',
  moves: {
    'Scatter Thorns': { does: [deal(4), add(1, burr, 'discard pile')], next: 'Dive' },
    Dive: { does: [deal(11)], next: [['Scatter Thorns', 50], 'Dive'] },
  },
});

export const hedgeToad = enemy({
  name: 'Hedge Toad',
  health: [32, 38],
  first: 'Puff Up',
  moves: {
    'Puff Up': { does: [gain(9, 'guard'), gain(2, 'Bristles')], next: 'Tongue' },
    Tongue: { does: [deal(8), apply(2, 'Haze')], next: [['Tongue', 30], 'Puff Up'] },
  },
});

export const bearCub = enemy({
  name: 'Bear Cub',
  health: [58, 64],
  first: 'Sniff',
  below: { percent: 50, move: 'Bawl' },
  moves: {
    Sniff: { does: [], next: 'Swipe' },
    Swipe: { does: [deal(12)], next: [['Swipe', 50], 'Maul'] },
    Maul: { does: [deal(5, { times: 3 })], next: 'Sniff' },
    Bawl: { does: [gain(3, 'Fury')], next: 'Swipe' },
  },
});

export const frostMoth = enemy({
  name: 'Frost Moth',
  health: [46, 52],
  first: 'Snow Dust',
  moves: {
    'Snow Dust': { does: [apply(2, 'Haze'), add(2, wetWings, 'draw pile')], next: 'Cold Beat' },
    'Cold Beat': { does: [deal(9)], next: [['Cold Beat', 40], 'Snow Dust'] },
  },
});

const drone = enemy({
  name: 'Drone',
  health: [10, 12],
  first: 'Buzz',
  moves: {
    Buzz: { does: [deal(4)], next: [['Buzz', 70], 'Guard Her'] },
    'Guard Her': { does: [gain(5, 'guard', { who: 'everyone on its side' })], next: 'Buzz' },
  },
});

export const hornetQueen = enemy({
  name: 'Hornet Queen',
  health: [150, 150],
  first: 'Summon',
  below: { percent: 50, move: 'Fury of the Nest' },
  moves: {
    Summon: { does: [call(1, drone), gain(8, 'guard')], next: 'Long Sting' },
    'Long Sting': { does: [deal(14)], next: [['Hail of Stings', 50], 'Drip'] },
    Drip: { does: [deal(6), apply(3, 'Sting')], next: 'Summon' },
    'Hail of Stings': { does: [deal(3, { times: 5 })], next: 'Summon' },
    'Fury of the Nest': { does: [call(2, drone), gain(2, 'Fury', { who: 'everyone on its side' })], next: 'Hail of Stings' },
  },
});
