// What the tests share: a store in memory, and waiting for everything to be done.

import type { Store } from './runtime.ts';

/** Keeps a copy of everything, as a database would. */
export class MemoryStore implements Store {
  readonly values = new Map<string, string>();
  /** How many more times saving a key fails. */
  readonly failing = new Map<string, number>();

  read(key: string): unknown {
    const value = this.values.get(key);
    return value === undefined ? undefined : JSON.parse(value);
  }

  list(prefix: string): [string, unknown][] {
    return [...this.values.keys()].filter((k) => k.startsWith(prefix)).map((k) => [k, this.read(k)]);
  }

  commit(writes: Map<string, unknown>): void {
    for (const key of writes.keys()) {
      const left = this.failing.get(key) ?? 0;
      if (left === 0) continue;
      this.failing.set(key, left - 1);
      throw new Error(`cannot save ${key}`);
    }
    for (const [key, value] of writes) {
      if (value === undefined) this.values.delete(key);
      else this.values.set(key, JSON.stringify(value));
    }
  }
}

export const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
};
