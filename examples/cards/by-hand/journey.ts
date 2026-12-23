import { burr, cards, flowerRow, frostbite, hiveTool, pokeTheNest, smokePuff, waxWall, wetWings } from './cards.ts';
import { bearCub, frostMoth, hedgeToad, hornetQueen, miteCloud, paperWasp, robberBee, shrike } from './enemies.ts';
import { enemiesHave, enemyHitsDeal, restsHeal } from './engine/rules.ts';
import {
  coins, type Event, fighting, finding, type Game, healing, healingPercent, type HeroSheet, type Level, losingHealth, nothing, offering,
  perhaps, randomKeepsake, receiving, removing, upgrading,
} from './engine/run.ts';
import { keepsakes, oldSmoker, pressedFlower, strawHat } from './keepsakes.ts';

export const tansy: HeroSheet = {
  name: 'Tansy',
  says: 'She hums to her bees, and they hum back.',
  health: 70,
  coins: 60,
  carries: oldSmoker,
  deck: [[5, hiveTool], [4, waxWall], [1, smokePuff]],
};

export const uncleBram: HeroSheet = {
  name: 'Uncle Bram',
  says: 'He has been stung by everything, and forgives nothing.',
  health: 78,
  coins: 20,
  carries: strawHat,
  deck: [[4, hiveTool], [4, waxWall], [1, pokeTheNest], [1, flowerRow]],
};

export const mildAutumn: Level = { name: 'Mild Autumn', changes: [], adds: [] };
export const earlyFrost: Level = { name: 'Early Frost', addsTo: mildAutumn, changes: [enemiesHave(10), restsHeal(-25)], adds: [] };
export const hardWinter: Level = { name: 'Hard Winter', addsTo: earlyFrost, changes: [enemyHitsDeal(15)], adds: [frostbite] };

const events: Event[] = [
  {
    name: 'The Empty Hive',
    says: 'A hive in the ditch. Nobody is home, but it still smells sweet.',
    choices: [
      { words: 'Take the honey', gives: [healing(15), receiving(wetWings)] },
      { words: 'Take the wax', gives: [removing(1)] },
    ],
  },
  {
    name: 'The Old Beekeeper',
    says: 'She looks at your hands and shakes her head.',
    choices: [
      { words: 'Let her teach you', gives: [upgrading(1)] },
      { words: 'Pay for a lesson', costs: 40, gives: [upgrading(2)] },
      { words: 'Walk on', gives: [nothing] },
    ],
  },
  {
    name: 'Something in the Tree',
    says: 'High up, something hums. It could be friends.',
    choices: [
      { words: 'Reach in', gives: [perhaps(60, [randomKeepsake], [losingHealth(9), receiving(burr)])] },
      { words: 'Leave it alone', gives: [coins(12)] },
    ],
  },
  {
    name: 'The Frozen Ford',
    says: 'The bridge is gone. The water is black, and very cold.',
    choices: [
      { words: 'Wade across', gives: [receiving(frostbite), coins(45)] },
      { words: 'Take the long way', gives: [losingHealth(6)] },
    ],
  },
  {
    name: "The Queen's Garden",
    says: 'One flower is still open. A wasp sits on either side of it.',
    choices: [
      { words: 'Pick it', gives: [fighting(paperWasp, paperWasp), finding(pressedFlower)] },
      { words: 'Bow and leave', gives: [healing(5)] },
    ],
  },
];

export const theLastHive: Game = {
  cards,
  keepsakes,
  events,
  road: [
    ['easy fight'],
    ['easy fight', 'event'],
    ['easy fight', 'event'],
    ['fight', 'shop'],
    ['rest'],
    ['hard fight', 'fight'],
    ['event', 'shop'],
    ['fight', 'event'],
    ['rest', 'shop'],
    ['hard fight', 'fight'],
    ['rest'],
    ['last fight'],
  ],
  fights: {
    'easy fight': [[paperWasp], [miteCloud, miteCloud], [robberBee]],
    fight: [[shrike], [hedgeToad], [paperWasp, paperWasp], [robberBee, miteCloud]],
    'hard fight': [[bearCub], [frostMoth], [hedgeToad, shrike]],
    'last fight': [[hornetQueen]],
  },
  rewards: {
    'easy fight': [coins([10, 16]), offering(3)],
    fight: [coins([16, 24]), offering(3)],
    'hard fight': [coins([28, 36]), offering(3), randomKeepsake],
  },
  odds: [['rare', 8], ['uncommon', 32], 'common'],
  rest: [
    { words: 'Sleep by the fire', gives: [healingPercent(30)] },
    { words: 'Mend your tools', gives: [upgrading(1)] },
  ],
  shop: {
    cards: [
      { count: 3, rarity: 'common', price: [40, 55] },
      { count: 2, rarity: 'uncommon', price: [65, 80] },
      { count: 1, rarity: 'rare', price: [120, 140] },
    ],
    keepsakes: { count: 2, price: [110, 140] },
    removal: 60,
  },
};
