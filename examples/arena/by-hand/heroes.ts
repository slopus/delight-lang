import { cleanse, damage, give, heal, type HeroSheet, pull, push } from './engine/content.ts';

const wick: HeroSheet = {
  name: 'Wick',
  says: 'Somebody has to go first.',
  health: 220,
  speed: 5,
  abilities: [
    {
      name: 'Spark',
      cooldown: 0.6,
      reach: { how: 'throw', what: 'spark', metres: 12, speed: 20 },
      hit: { who: 'first', does: [damage(22)] },
      starts: 'at once',
      screen: 'yours',
    },
    {
      name: 'Oil Bottle',
      cooldown: 8,
      windsUp: 0.2,
      reach: { how: 'lob', what: 'bottle', metres: 9, lands: 0.5 },
      enemies: { within: 2.5, does: [damage(15), give('Burning', 3)] },
      starts: 'at once',
      screen: 'theirs',
    },
    {
      name: 'Quick Feet',
      cooldown: 7,
      reach: { how: 'dash', metres: 5, seconds: 0.2 },
      you: [give('Quick', 1)],
      starts: 'at once',
    },
    {
      name: 'Flare',
      cooldown: 30,
      windsUp: 0.3,
      reach: { how: 'lob', what: 'flare', metres: 14, lands: 0.8 },
      enemies: { within: 6, does: [damage(40), give('Lit', 5)] },
      starts: 'a moment later',
      screen: 'theirs',
    },
  ],
};

const oldMarla: HeroSheet = {
  name: 'Old Marla',
  says: 'Nobody crosses for free.',
  health: 340,
  speed: 4.4,
  abilities: [
    {
      name: 'Oar',
      cooldown: 0.9,
      windsUp: 0.2,
      reach: { how: 'swing', what: 'oar', metres: 3 },
      hit: { who: 'every', does: [damage(28)] },
      starts: 'at once',
      screen: 'yours',
    },
    {
      name: 'Shove Off',
      cooldown: 9,
      reach: { how: 'swing', what: 'oar', metres: 3.5 },
      hit: { who: 'every', does: [damage(10), push(5)] },
      starts: 'at once',
      screen: 'yours',
    },
    {
      name: 'Boat Hook',
      cooldown: 12,
      windsUp: 0.3,
      reach: { how: 'throw', what: 'hook', metres: 10, speed: 16 },
      hit: { who: 'first', does: [damage(15), pull(6)] },
      starts: 'at once',
      screen: 'theirs',
    },
    {
      name: 'Storm Coat',
      cooldown: 25,
      youAndFriends: { within: 5, does: [give('Sheltered', 4)] },
      starts: 'at once',
    },
  ],
};

const pip: HeroSheet = {
  name: 'Pip',
  says: 'Race you to the lighthouse!',
  health: 190,
  speed: 5.6,
  abilities: [
    {
      name: 'Paper Dart',
      cooldown: 0.35,
      reach: { how: 'throw', what: 'dart', metres: 9, speed: 24 },
      hit: { who: 'first', does: [damage(13)] },
      starts: 'at once',
      screen: 'yours',
    },
    {
      name: 'Updraft',
      cooldown: 5,
      reach: { how: 'dash', metres: 7, seconds: 0.35 },
      hit: { who: 'every', does: [damage(15)] },
      starts: 'at once',
      screen: 'yours',
    },
    {
      name: 'Tailwind',
      cooldown: 14,
      youAndFriends: { within: 6, does: [give('Quick', 3)] },
      starts: 'at once',
    },
    {
      name: 'Kite String',
      cooldown: 22,
      windsUp: 0.3,
      reach: { how: 'throw', what: 'string', metres: 11, speed: 18, width: 1.5 },
      hit: { who: 'every', does: [damage(20), give('Tangled', 1.5)] },
      starts: 'at once',
      screen: 'theirs',
    },
  ],
};

const doctorBrine: HeroSheet = {
  name: 'Doctor Brine',
  says: 'This will taste awful. Drink.',
  health: 230,
  speed: 4.8,
  abilities: [
    {
      name: 'Cold Salt',
      cooldown: 0.8,
      reach: { how: 'throw', what: 'salt', metres: 10, speed: 18 },
      hit: { who: 'first', does: [damage(16), give('Chilled', 1)] },
      starts: 'at once',
      screen: 'yours',
    },
    {
      name: 'Warm Tonic',
      cooldown: 4,
      reach: { how: 'choose a friend', metres: 9 },
      friend: [heal(40), give('Mending', 3)],
      starts: 'at once',
    },
    {
      name: 'Smelling Salts',
      cooldown: 16,
      reach: { how: 'choose a friend', metres: 9 },
      friend: [cleanse, give('Quick', 1.5)],
      starts: 'at once',
    },
    {
      name: 'Big Kettle',
      cooldown: 28,
      windsUp: 0.5,
      standsStill: true,
      puts: { what: 'kettle', seconds: 6, every: 1, youAndFriends: { within: 4, does: [heal(14)] } },
      starts: 'a moment later',
    },
  ],
};

const hush: HeroSheet = {
  name: 'Hush',
  says: 'You had two lanterns a moment ago.',
  health: 200,
  speed: 5.3,
  abilities: [
    {
      name: 'Hook Knife',
      cooldown: 0.7,
      reach: { how: 'swing', what: 'knife', metres: 2.2 },
      hit: { who: 'every', does: [damage(27)] },
      starts: 'at once',
      screen: 'yours',
    },
    {
      name: 'Into the Mist',
      cooldown: 14,
      windsUp: 0.3,
      you: [give('Hidden', 4)],
      starts: 'at once',
    },
    {
      name: 'Smoke Pot',
      cooldown: 18,
      reach: { how: 'lob', what: 'pot', metres: 8, lands: 0.4 },
      puts: {
        what: 'smoke',
        seconds: 5,
        every: 0.25,
        youAndFriends: { within: 3, does: [give('Hidden', 0.5)] },
        enemies: { within: 3, does: [give('Chilled', 0.5)] },
      },
      starts: 'at once',
      screen: 'theirs',
    },
    {
      name: 'Behind You',
      cooldown: 24,
      windsUp: 0.2,
      reach: { how: 'dash', metres: 6, seconds: 0.25 },
      hit: { who: 'every', does: [damage(40), give('Dazed', 0.6)] },
      starts: 'at once',
      screen: 'theirs',
    },
  ],
};

const bellamy: HeroSheet = {
  name: 'Bellamy',
  says: 'Cover your ears.',
  health: 260,
  speed: 4.7,
  abilities: [
    {
      name: 'Hand Bell',
      cooldown: 0.8,
      reach: { how: 'send', what: 'ring', metres: 8 },
      hit: { who: 'every', does: [damage(18)] },
      starts: 'at once',
      screen: 'yours',
    },
    {
      name: 'Low Note',
      cooldown: 10,
      windsUp: 0.4,
      enemies: { within: 4.5, does: [damage(22), give('Chilled', 2)] },
      starts: 'at once',
      screen: 'theirs',
    },
    {
      name: 'Marching Song',
      cooldown: 16,
      youAndFriends: { within: 7, does: [give('Stirred', 4)] },
      starts: 'at once',
    },
    {
      name: 'The Great Bell',
      cooldown: 35,
      windsUp: 0.8,
      standsStill: true,
      enemies: { within: 7, does: [damage(30), give('Dazed', 1.2)] },
      starts: 'a moment later',
      screen: 'theirs',
    },
  ],
};

export const heroes = [wick, oldMarla, pip, doctorBrine, hush, bellamy];
