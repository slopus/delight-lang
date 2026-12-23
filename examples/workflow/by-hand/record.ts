import { years } from './engine/calendar.ts';
import type { Facts } from './engine/shapes.ts';
import type { Entry, World } from './engine/world.ts';
import { calendar } from './facts.ts';

const forgotten = ['name', 'email', 'oldAddress', 'newAddress', 'photo'];

/** When `tidy` has something to do for a move that is over. */
export function tidyDue(entries: Entry[]): number[] {
  const over = entries.find((e) => e.key === 'over');
  return over ? [calendar.add(over.at, years(1)), calendar.add(over.at, years(7))] : [];
}

/** Forgets who the customer was after a year, and everything after seven. */
export async function tidy(world: World): Promise<void> {
  const { journal } = world;
  const entries = await journal.read();
  const now = world.now();
  const [forget, remove] = tidyDue(entries);
  if (remove !== undefined && now >= remove) await journal.replace([]);
  else if (forget !== undefined && now >= forget) await journal.replace(withoutPersonalFacts(entries));
}

function withoutPersonalFacts(entries: Entry[]): Entry[] {
  const all = entries.flatMap((e) => [e, ...(e.redone ?? [])]);
  const values = all.flatMap(({ facts = {} }) => forgotten.flatMap((name) => (facts[name] as string | undefined) ?? []));
  values.sort((a, b) => b.length - a.length);
  const clean = (value: unknown): unknown => {
    if (typeof value === 'string') return values.reduce((text, v) => (v ? text.replaceAll(v, '…') : text), value);
    if (Array.isArray(value)) return value.map(clean);
    return value;
  };
  const cleanFacts = (facts: Facts) =>
    Object.fromEntries(Object.entries(facts).flatMap(([k, v]) => (forgotten.includes(k) ? [] : [[k, clean(v)]])));
  const cleanEntry = (e: Entry): Entry => ({
    ...e,
    ...(e.facts && { facts: cleanFacts(e.facts) }),
    ...(e.text && { text: clean(e.text) as string }),
    ...(e.redone && { redone: e.redone.map(cleanEntry) }),
  });
  return entries.map(cleanEntry);
}
