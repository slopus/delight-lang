// Reads a drawing, and finds the ways through it. A way is a line from middle to middle of
// its squares, in units of 1/20000 of a square, so that every position is a whole number.

export const SQUARE = 20_000;

export interface Point {
  x: number;
  y: number;
}

export interface Way {
  points: Point[];
  length: number;
}

export interface Field {
  /** Places to build by "x,y", and whether something must be cleared first. */
  places: Map<string, { blocked: boolean }>;
  /** By entrance, for those who walk and those who fly. */
  ways: Map<string, { walk: Way; fly: Way }>;
}

export const key = (x: number, y: number) => `${x},${y}`;
export const middle = (x: number, y: number): Point => ({ x: x * SQUARE, y: y * SQUARE });
export const distance = (a: Point, b: Point) => Math.floor(Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2));
export const near = (a: Point, b: Point, squares: number) =>
  (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= Math.round(squares * SQUARE) ** 2;

const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

export function readMap(drawing: string): Field {
  const rows = drawing.trim().split('\n');
  const at = (x: number, y: number) => rows[y]?.[x] ?? ' ';
  const places: Field['places'] = new Map();
  const entrances: { name: string; x: number; y: number }[] = [];
  let goal = { x: -1, y: -1 };
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === '+' || c === '%') places.set(key(x, y), { blocked: c === '%' });
      if (c === '*') goal = { x, y };
      if (/[A-Z]/.test(c)) entrances.push({ name: c, x, y });
    }),
  );

  // How far every square of the path is from the goal.
  const far = new Map([[key(goal.x, goal.y), 0]]);
  const queue = [goal];
  for (const { x, y } of queue) {
    for (const [dx, dy] of SIDES) {
      const next = { x: x + dx, y: y + dy };
      if (at(next.x, next.y) !== '#' || far.has(key(next.x, next.y))) continue;
      far.set(key(next.x, next.y), far.get(key(x, y))! + 1);
      queue.push(next);
    }
  }

  const walk = (name: string, x: number, y: number): Way => {
    const points = [middle(x, y)];
    let left = Infinity;
    while (left > 0) {
      const [next] = SIDES.map(([dx, dy]) => ({ x: x + dx, y: y + dy, far: far.get(key(x + dx, y + dy)) ?? Infinity }))
        .filter((n) => n.far < left)
        .sort((a, b) => a.far - b.far);
      if (!next) throw new Error(`no way from ${name} to the goal`);
      ({ x, y, far: left } = next);
      points.push(middle(x, y));
    }
    return { points, length: (points.length - 1) * SQUARE };
  };

  const ways: Field['ways'] = new Map();
  for (const { name, x, y } of entrances.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const points = [middle(x, y), middle(goal.x, goal.y)];
    ways.set(name, { walk: walk(name, x, y), fly: { points, length: distance(points[0]!, points[1]!) } });
  }
  return { places, ways };
}

/** Where someone is who has come `gone` units along a way. */
export function along(way: Way, gone: number): Point {
  const each = way.length / (way.points.length - 1);
  const i = Math.min(Math.floor(gone / each), way.points.length - 2);
  const [a, b] = [way.points[i]!, way.points[i + 1]!];
  const part = gone - i * each;
  return {
    x: a.x + Math.floor(((b.x - a.x) * part) / each),
    y: a.y + Math.floor(((b.y - a.y) * part) / each),
  };
}
