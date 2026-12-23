// Someone who plays by simple rules: builds a list of towers where most of the path is in
// reach, then upgrades, and uses every ability in a crowd. The tests of the game use it.

import type { DifficultyName, TowerName } from './content.ts';
import { Game } from './game.ts';
import { LEVELS } from './levels.ts';
import { along, middle, near, SQUARE } from './map.ts';

const PLANS: TowerName[][] = [
  ['lamp', 'bell', 'lamp', 'iceHouse', 'lamp', 'harpoon', 'lamp'],
  ['lamp', 'bell', 'lamp', 'firePot', 'mirror', 'lamp', 'lamp', 'harpoon', 'iceHouse'],
  ['lamp', 'bell', 'lamp', 'searchlight', 'mirror', 'harpoon', 'lamp', 'firePot', 'lamp', 'harpoon'],
];

export function play(level: number, difficulty: DifficultyName, seed: number): Game {
  const game = new Game(LEVELS[level]!, difficulty, seed);
  const plan = [...PLANS[level]!];
  const spots = bestSpots(game);
  for (let step = 0; game.state === 'playing'; step++) {
    if (step > 100_000) throw new Error('this game does not end');
    if (step % 5 === 0) {
      const spot = spots[0];
      if (plan[0] && spot && game.build(plan[0], spot.x, spot.y)) {
        plan.shift();
        spots.shift();
      }
      if (!plan.length || game.money > 250) {
        game.towers.find((t) => t.upgrades[0] && game.upgrade(t.x, t.y, t.upgrades[0].name));
      }
      if (game.foes.length > 4) {
        const { x, y } = game.foes[0]!.at;
        game.use('flare', Math.round(x / SQUARE), Math.round(y / SQUARE));
        game.use('coldSnap');
        game.use('allHands');
      }
    }
    game.step();
  }
  return game;
}

function bestSpots({ field }: Game): { x: number; y: number }[] {
  const reached = (x: number, y: number) =>
    [...field.ways.values()].reduce((sum, { walk }) => {
      const squares = Array.from({ length: walk.points.length }, (_, i) => along(walk, i * SQUARE));
      return sum + squares.filter((at) => near(at, middle(x, y), 3)).length;
    }, 0);
  return [...field.places]
    .filter(([, place]) => !place.blocked)
    .map(([at]) => {
      const [x, y] = at.split(',').map(Number) as [number, number];
      return { x, y, reached: reached(x, y) };
    })
    .sort((a, b) => b.reached - a.reached);
}
