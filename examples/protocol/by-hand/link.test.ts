import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import type { Link } from './connection.ts';

export interface Weather {
  loss: number;
  repeat: number;
  delayMs: [number, number];
}

/** Two ends of a link in memory that loses, repeats, delays and so reorders what it carries. */
export function linkPair(weather: Weather, random: () => number): { ends: [Link, Link]; cut(): void } {
  let open = true;
  const later = (then: () => void) => {
    const [from, to] = weather.delayMs;
    setTimeout(then, from + random() * (to - from));
  };
  const cut = () => {
    if (!open) return;
    open = false;
    later(() => ends.forEach((end) => end.onClose()));
  };
  const end = (other: () => Link): Link => ({
    send(bytes) {
      if (!open || random() < weather.loss) return;
      const copies = random() < weather.repeat ? 2 : 1;
      for (let i = 0; i < copies; i++) later(() => other().onMessage(bytes));
    },
    close: cut,
    onMessage: () => {},
    onClose: () => {},
  });
  const ends: [Link, Link] = [end(() => ends[1]), end(() => ends[0])];
  return { ends, cut };
}

/** Random numbers that are the same each time. */
export function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Lets time pass in small steps, and whatever was promised happen in between. */
export async function pass(ms: number, step = 10): Promise<void> {
  for (let t = 0; t < ms; t += step) {
    mock.timers.tick(step);
    await new Promise((done) => setImmediate(done));
  }
}

test('the link loses, repeats and reorders', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ends } = linkPair({ loss: 0.2, repeat: 0.1, delayMs: [10, 200] }, seeded(1));
  const got: number[] = [];
  ends[1].onMessage = (bytes) => got.push(bytes[0]!);
  for (let i = 0; i < 100; i++) ends[0].send(Uint8Array.of(i));
  t.mock.timers.tick(200);
  assert.ok(new Set(got).size < 100, 'loses');
  assert.ok(got.length > new Set(got).size, 'repeats');
  assert.notDeepEqual(got, got.toSorted((a, b) => a - b), 'reorders');
});
