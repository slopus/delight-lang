/** Chance from a seed: the same seed gives the same numbers in the same order. */
export class Chance {
  #state: number;

  constructor(seed: number) {
    this.#state = seed | 0;
  }

  /** A whole number from 0 up to, but not including, `n`. This is mulberry32. */
  below(n: number): number {
    this.#state = (this.#state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.#state ^ (this.#state >>> 15), 1 | this.#state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
  }

  between([from, to]: readonly [number, number]): number {
    return from + this.below(to - from + 1);
  }

  pick<T>(items: readonly T[]): T {
    return items[this.below(items.length)]!;
  }

  shuffle<T>(items: T[]): void {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.below(i + 1);
      [items[i], items[j]] = [items[j]!, items[i]!];
    }
  }

  /** One of several, each with its chance in percent; the last has what is left. */
  weighted<T>(odds: Odds<T>): T {
    if (odds.length === 1) return odds[0] as T;
    let roll = this.below(100);
    for (const [item, percent] of odds.slice(0, -1) as [T, number][]) {
      if (roll < percent) return item;
      roll -= percent;
    }
    return odds.at(-1) as T;
  }
}

export type Odds<T> = readonly [...(readonly [T, number])[], T];
