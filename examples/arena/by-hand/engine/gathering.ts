import { match } from '../harbour.ts';
import { heroes } from '../heroes.ts';
import { waiting as rules } from '../tuning.ts';

/** Someone who wants to play. Times are in seconds. */
export interface Waiting {
  id: string;
  mode: string;
  skill: number;
  /** How long a signal takes there and back. */
  signal: number;
  since: number;
  /** The same for friends who wait together. */
  friends: string | null;
  hero: string;
}

export interface Seat {
  /** `null` for a bot. */
  id: string | null;
  hero: string;
}
export interface Match {
  mode: string;
  teams: Seat[][];
}

/** The matches that can begin now, the longest wait first. */
export function gather(waiting: Waiting[], now: number): Match[] {
  const matches: Match[] = [];
  let left = waiting.filter((p) => p.signal <= rules.signal);
  for (;;) {
    const teams = firstMatch(left, now);
    if (!teams) return matches;
    matches.push({ mode: teams.flat()[0]!.mode, teams: teams.map(seats) });
    left = left.filter((p) => !teams.flat().includes(p));
  }
}

function firstMatch(waiting: Waiting[], now: number): Waiting[][] | undefined {
  const groups = [...Map.groupBy(waiting, (p) => p.friends ?? p).values()].filter((g) => g.length <= match.size);
  for (const first of groups) {
    const teams: Waiting[][] = [[], []];
    for (const group of [first, ...groups.filter((g) => g !== first)]) {
      if (!group.every((p) => teams.flat().every((q) => fit(p, q, now)))) continue;
      const byRoom = teams.toSorted((a, b) => a.length - b.length);
      byRoom.find((team) => team.length + group.length <= match.size)?.push(...group);
    }
    const players = teams.flat();
    if (players.length === 2 * match.size || now - first[0]!.since >= rules.botsAfter) return teams;
  }
  return undefined;
}

function fit(a: Waiting, b: Waiting, now: number): boolean {
  const waited = now - Math.min(a.since, b.since);
  return a.mode === b.mode && Math.abs(a.skill - b.skill) <= rules.skillApart + rules.widerBy * Math.floor(waited / rules.widerEvery);
}

/** Nobody plays the same hero as a friend. */
function seats(team: Waiting[]): Seat[] {
  const taken: Seat[] = [];
  const free = () => heroes.find((h) => !taken.some((s) => s.hero === h.name))!.name;
  for (const { id, hero } of team) taken.push({ id, hero: taken.some((s) => s.hero === hero) ? free() : hero });
  while (taken.length < match.size) taken.push({ id: null, hero: free() });
  return taken;
}
