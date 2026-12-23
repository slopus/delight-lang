/** A place or a way, in millimetres. */
export interface Point {
  x: number;
  y: number;
}

export const BODY = 500;

/** To the nearest whole number, and halves away from 0, so that both sides of a map are alike. */
export const round = (n: number) => Math.sign(n) * Math.round(Math.abs(n));
export const mm = (metres: number) => round(metres * 1000);

export const plus = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const length = (a: Point) => Math.sqrt(dot(a, a));
export const near = (a: Point, b: Point, distance: number) => dot(minus(a, b), minus(a, b)) <= distance * distance;

/** The way of this distance in a direction. */
export const towards = (way: Point, distance: number): Point => {
  const l = length(way);
  return { x: round((way.x * distance) / l), y: round((way.y * distance) / l) };
};
/** The first `n` of `of` equal parts of a way. */
export const part = (way: Point, n: number, of: number): Point => ({ x: round((way.x * n) / of), y: round((way.y * n) / of) });

/** Whether `p` is at most `distance` from the line between `a` and `b`. */
export function nearLine(p: Point, a: Point, b: Point, distance: number): boolean {
  const way = minus(b, a);
  const to = minus(p, a);
  const along = dot(way, to);
  if (along <= 0) return near(p, a, distance);
  if (along >= dot(way, way)) return near(p, b, distance);
  return cross(way, to) ** 2 <= distance * distance * dot(way, way);
}

/** The squares of a map, of which some are walls. */
export class Grid {
  readonly rows: string[];
  readonly size: number;

  constructor(rows: string[], size: number) {
    this.rows = rows;
    this.size = size;
  }

  at(p: Point): string {
    return this.rows[Math.floor(p.y / this.size)]?.[Math.floor(p.x / this.size)] ?? '#';
  }

  wall(column: number, row: number): boolean {
    return (this.rows[row]?.[column] ?? '#') === '#';
  }

  /** The middles of all squares with this letter. */
  places(letter: string): Point[] {
    return this.rows.flatMap((row, y) =>
      [...row].flatMap((l, x) => (l === letter ? [{ x: (x + 0.5) * this.size, y: (y + 0.5) * this.size }] : [])),
    );
  }

  /** Whether the straight line from `a` to `b` crosses no wall. It may touch one, but not go between two that touch each other. */
  free(a: Point, b: Point): boolean {
    const { size } = this;
    const edge = (p: number, q: number) => p === q && p % size === 0;
    if (edge(a.x, b.x) && !this.#open(a.y, b.y, (row) => this.wall(a.x / size - 1, row) && this.wall(a.x / size, row))) return false;
    if (edge(a.y, b.y) && !this.#open(a.x, b.x, (column) => this.wall(column, a.y / size - 1) && this.wall(column, a.y / size))) return false;
    const [left, right] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
    const [top, bottom] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
    const way = minus(b, a);
    for (let row = Math.floor(top / size); row * size < bottom || row * size <= top; row++) {
      for (let column = Math.floor(left / size); column * size < right || column * size <= left; column++) {
        if (!this.wall(column, row)) continue;
        const [x, y] = [column * size, row * size];
        if (right <= x || left >= x + size || bottom <= y || top >= y + size) continue;
        const sides = [[x, y], [x + size, y], [x, y + size], [x + size, y + size]].map(([cx, cy]) => cross(way, minus({ x: cx!, y: cy! }, a)));
        if ((way.x === 0 && way.y === 0) || (Math.min(...sides) < 0 && Math.max(...sides) > 0)) return false;
      }
    }
    return true;
  }

  /** Whether there is no wall along an edge of squares. */
  #open(from: number, to: number, wall: (at: number) => boolean): boolean {
    for (let at = Math.floor(Math.min(from, to) / this.size); at * this.size < Math.max(from, to); at++) if (wall(at)) return false;
    return true;
  }

  /** Where a body gets to that wants to go this way: first in x, then in y, up to the walls. */
  slide(from: Point, way: Point): Point {
    const x = this.#along(from.x, way.x, from.y, (along, across) => this.wall(along, across));
    return { x, y: this.#along(from.y, way.y, x, (along, across) => this.wall(across, along)) };
  }

  #along(at: number, by: number, across: number, wall: (along: number, across: number) => boolean): number {
    const { size } = this;
    const blocked = (line: number) => {
      for (let i = Math.floor((across - BODY) / size); i * size < across + BODY; i++) if (wall(line, i)) return true;
      return false;
    };
    if (by > 0) {
      for (let line = Math.ceil((at + BODY) / size); line * size < at + BODY + by; line++) if (blocked(line)) return line * size - BODY;
    } else {
      for (let line = Math.floor((at - BODY) / size) - 1; (line + 1) * size > at - BODY + by; line--) if (blocked(line)) return (line + 1) * size + BODY;
    }
    return at + by;
  }
}
