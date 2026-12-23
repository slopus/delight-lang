/** Whole numbers from `from` up to and including `to`. */
export interface Range {
  from: number;
  to: number;
}

/** `ranges` with one more, in order; those that touch become one. */
export function join(ranges: Range[], added: Range): Range[] {
  const apart = ranges.filter((r) => r.to < added.from - 1 || r.from > added.to + 1);
  const touching = [added, ...ranges.filter((r) => !apart.includes(r))];
  const whole = {
    from: Math.min(...touching.map((r) => r.from)),
    to: Math.max(...touching.map((r) => r.to)),
  };
  return [...apart, whole].sort((a, b) => a.from - b.from);
}

/** `ranges` without the numbers up to `end`. */
export function cut(ranges: Range[], end: number): Range[] {
  return ranges.filter((r) => r.to > end).map((r) => ({ from: Math.max(r.from, end + 1), to: r.to }));
}
