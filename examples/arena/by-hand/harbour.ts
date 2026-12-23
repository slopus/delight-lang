import { type GameMap, give, heal, type Mode, type Pickup } from './engine/content.ts';

export const modes: Mode[] = [
  {
    name: 'Light the Lamps',
    says: 'Light the lamps, and keep them burning.',
    take: { how: 'stand', thing: 'L', within: 3, seconds: 3 },
    points: 1,
    pointsToWin: 100,
    roundsToWin: 2,
    timeLimit: 240,
    comesBackAfter: 6,
    comesBackWith: [give('Fresh', 2)],
  },
  {
    name: 'Carry the Ember',
    says: 'One ember still glows. Bring it home.',
    take: { how: 'carry', thing: 'E', carrierHas: 'Laden', goesBackAfter: 10 },
    points: 1,
    pointsToWin: 3,
    roundsToWin: 1,
    timeLimit: 360,
    comesBackAfter: 8,
    comesBackWith: [give('Fresh', 2)],
  },
];

export const pickups = {
  'Hot Tea': { letter: 't', does: [heal(60)], again: 20 },
  'Gull Feather': { letter: 'f', does: [give('Quick', 4)], again: 25 },
} satisfies Record<string, Pickup>;

export type PickupName = keyof typeof pickups;

export const match = {
  teams: [
    { name: 'North Quay', home: 'N' },
    { name: 'South Quay', home: 'S' },
  ],
  size: 3,
  roundBeginsAfter: 5,
} as const;

/** `#` is a wall, `~` is mist, and `L` and `E` are what the modes are about. */
export const SQUARE = 2;
export const maps: GameMap[] = [
  {
    name: 'Fish Market',
    says: 'Narrow stalls, and cold mist from the ice.',
    rows: [
      '###########################',
      '#      #           #      #',
      '#      #   ~~~~~   #      #',
      '#  ##    L ~~~~~ L    ##  #',
      '#  ##  #   ~~~~~   #  ##  #',
      '#N     #           #     S#',
      '#N   t  ##   E   ##  t   S#',
      '#N     #           #     S#',
      '#  ##  #   ## ##   #  ##  #',
      '#  ##      ## ##      ##  #',
      '#      #           #      #',
      '# ~~   #  f  L  f  #   ~~ #',
      '# ~~                   ~~ #',
      '###########################',
    ],
  },
  {
    name: 'Boat Yard',
    says: 'Long hulls, long views, and nowhere to sit.',
    rows: [
      '###########################',
      '#          #   #          #',
      '#  L       # t #       L  #',
      '#      ##  #   #  ##      #',
      '#  ~~  ##         ##  ~~  #',
      '#  ~~     #     #     ~~  #',
      '#N        #  E  #        S#',
      '#N   ###           ###   S#',
      '#N                       S#',
      '#          #####          #',
      '#  ##  ~~         ~~  ##  #',
      '#  ##  ~~    L    ~~  ##  #',
      '#   f  ~~         ~~  f   #',
      '###########################',
    ],
  },
];
