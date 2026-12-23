import { card } from './engine/content.ts';
import {
  add, apply, atStartOfYourTurn, deal, draw, drawMore, energyMore, gain, heal, ifAttackPlanned, ifDefeated, ifItHas, ifStillHeld,
  keepGuard, lose, loseAll, loseBadStatuses, wheneverYouPlay, whenUpgraded,
} from './engine/rules.ts';

// ---- Attacks ----

export const hiveTool = card('Hive Tool', 'starting', 'attack', 1, [deal([6, 9])]);
export const smokePuff = card('Smoke Puff', 'starting', 'attack', 1, [deal([4, 6]), apply([1, 2], 'Haze')]);
const strayBee = card('Stray Bee', 'special', 'attack', 0, [deal(3)], ['Once']);

const attacks = [
  hiveTool,
  smokePuff,
  strayBee,
  card('Broom Sweep', 'common', 'attack', 1, [deal([6, 9], { to: 'all enemies' })]),
  card('Thrown Frame', 'common', 'attack', 2, [deal([13, 17])]),
  card('Two Quick Jabs', 'common', 'attack', 1, [deal(4, { times: [2, 3] })]),
  card('Honey Splash', 'common', 'attack', 1, [deal([5, 7]), apply([2, 3], 'Sticky')]),
  card('Loose Swarm', 'uncommon', 'attack', 1, [deal(3, { to: 'a random enemy', times: [4, 5] })]),
  card('Sore Spot', 'uncommon', 'attack', 1, [deal([2, 3], { each: 'Sting', on: 'it' })]),
  card('Pry Bar', 'uncommon', 'attack', 1, [loseAll('guard', 'it'), deal([7, 10])]),
  card('Behind the Smoke', 'uncommon', 'attack', 1, [deal([7, 10]), ifItHas('Haze', draw(2))]),
  card('Pollen Storm', 'uncommon', 'attack', 2, [deal([5, 7], { to: 'all enemies', each: 'Pollen', on: 'you' }), loseAll('Pollen')]),
  card('Spade', 'rare', 'attack', 3, [deal([26, 34]), ifDefeated(gain(12, 'coins'))]),
  card('Falling Comb', 'rare', 'attack', [1, 0], [deal(1, { each: 'guard', on: 'you' })]),
];

// ---- Skills ----

export const waxWall = card('Wax Wall', 'starting', 'skill', 1, [gain([5, 8], 'guard')]);
export const pokeTheNest = card('Poke the Nest', 'starting', 'skill', 1, [apply([4, 6], 'Sting')]);

const skills = [
  waxWall,
  pokeTheNest,
  card('Net Veil', 'common', 'skill', 1, [gain([7, 10], 'guard'), draw(1)]),
  card('Thick Smoke', 'common', 'skill', 1, [gain([4, 6], 'guard'), apply([1, 2], 'Haze', { to: 'all enemies' })]),
  card('Gather Pollen', 'common', 'skill', 1, [gain(5, 'guard'), gain([2, 3], 'Pollen')]),
  card('Duck Down', 'common', 'skill', 0, [ifAttackPlanned(gain([5, 8], 'guard'))]),
  card('Angry Hum', 'uncommon', 'skill', 1, [apply([3, 5], 'Sting', { to: 'all enemies' })]),
  card('Seal the Cracks', 'uncommon', 'skill', 1, [gain([4, 5], 'guard', { each: 'Pollen', on: 'you' }), loseAll('Pollen')]),
  card('Open the Hive', 'uncommon', 'skill', 1, [add([2, 3], strayBee, 'hand')]),
  card('Waggle Dance', 'uncommon', 'skill', 0, [gain(1, 'energy'), draw([1, 2])], ['Once']),
  card('Cold Water', 'uncommon', 'skill', 1, [loseBadStatuses, gain([6, 10], 'guard')]),
  card('Spoon of Honey', 'uncommon', 'skill', 1, [heal([5, 8])], ['Once']),
  card('Stir It Up', 'rare', 'skill', 1, [apply(1, 'Sting', { each: 'Sting', on: 'it' })], [['Once', 'not upgraded']]),
  card('Royal Jelly', 'rare', 'skill', 2, [gain([3, 4], 'Fury')], ['Once', ['Ready', 'upgraded']]),
];

// ---- Habits ----

export const flowerRow = card('Flower Row', 'common', 'habit', 1, [atStartOfYourTurn(gain([1, 2], 'Pollen'))]);

const habits = [
  flowerRow,
  card('Busy Hands', 'uncommon', 'habit', 1, [wheneverYouPlay('skill', gain([2, 3], 'guard'))]),
  card('Old Grudge', 'uncommon', 'habit', [2, 1], [wheneverYouPlay('attack', apply(1, 'Sting', { to: 'a random enemy' }))]),
  card('Up Before Dawn', 'uncommon', 'habit', [2, 1], [drawMore(1)]),
  card('Standing Orders', 'rare', 'habit', [3, 2], [keepGuard]),
  card('Second Wind', 'rare', 'habit', 2, [whenUpgraded(draw(2)), energyMore(1)]),
];

// ---- Burdens ----

export const burr = card('Burr', null, 'burden', 1, [], ['Once']);
export const wetWings = card('Wet Wings', null, 'burden', null, [], ['Fleeting']);
export const frostbite = card('Frostbite', null, 'burden', null, [ifStillHeld(lose(2, 'health'))]);

export const cards = [...attacks, ...skills, ...habits, burr, wetWings, frostbite];
