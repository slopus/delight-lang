import type { Backend } from './promises.ts';
import type { Network, Place, World } from './world.ts';

const SLOT = 10_000;

interface State {
  percent: number;
  doubledAt: number;
  badSince: number | null;
}

/** Gives a new version of a service a growing share of requests, as long as it keeps its promises. */
export class Rollout {
  readonly #backend: Backend;
  readonly #world: World;
  readonly #percent = new Map<string, number>();
  #counts = new Map<string, { service: string; version: number; offer: string; ok: number; total: number }>();

  constructor(backend: Backend, world: World) {
    this.#backend = backend;
    this.#world = world;
  }

  pick(service: string): number {
    const { newest, before } = versions(this.#world.network, service);
    const percent = this.#percent.get(`${service}/${newest}`) ?? 0;
    return before === undefined || Math.random() * 100 < percent ? newest : before;
  }

  count(service: string, offer: string, version: number, ok: boolean): void {
    const key = `${service}/${version}/${offer}`;
    const sum = this.#counts.get(key) ?? { service, version, offer, ok: 0, total: 0 };
    this.#counts.set(key, { ...sum, ok: sum.ok + Number(ok), total: sum.total + 1 });
  }

  /** Puts together what every machine counted, and decides. */
  async update(): Promise<void> {
    const counts = [...this.#counts.values()];
    this.#counts = new Map();
    for (const service of this.#backend.services) {
      const { newest, before } = versions(this.#world.network, service.name);
      if (before === undefined) continue;
      const { value } = await this.#world.database.change(rolloutOf(service.name, newest), (rows) => {
        const now = Date.now();
        const slot = Math.floor(now / SLOT);
        for (const c of counts) {
          if (c.service !== service.name || c.version !== newest) continue;
          const sum = rows.get<typeof c>(`slot ${slot}`, c.offer) ?? { ...c, ok: 0, total: 0 };
          rows.put(`slot ${slot}`, c.offer, { ...c, ok: sum.ok + c.ok, total: sum.total + c.total });
        }
        const { startPercent, doubleEveryMs, backAfterMs } = this.#backend.versions;
        const state = rows.get<State>('state', 'now') ?? { percent: startPercent, doubledAt: now, badSince: null };
        const before = [...rows.all<{ ok: number; total: number }>(`slot ${slot - 1}`)];
        const broken = before.some(([name, { ok, total }]) => {
          const goal = service.offers.find((o) => o.name === name)?.percent ?? 0;
          return (ok / total) * 100 < goal;
        });
        // Without requests there is no news about it.
        if (before.length) state.badSince = broken ? (state.badSince ?? now) : null;
        const back = state.percent > 0 && state.badSince !== null && now - state.badSince >= backAfterMs;
        if (back) state.percent = 0;
        else if (state.badSince === null && now - state.doubledAt >= doubleEveryMs) {
          state.percent = Math.min(100, state.percent * 2);
          state.doubledAt = now;
        }
        rows.put('state', 'now', state);
        return { percent: state.percent, back };
      });
      this.#percent.set(`${service.name}/${newest}`, value.percent);
      if (value.back) this.#world.callTheTeam(`version ${newest} of ${service.name} broke its promises`);
    }
  }
}

function versions(network: Network, service: string): { newest: number; before: number | undefined } {
  const all = [...new Set(network.machines(service).map((m) => m.version))].sort((a, b) => b - a);
  return { newest: all[0] ?? 0, before: all[1] };
}

const rolloutOf = (service: string, version: number): Place => ({
  service: 'versions',
  key: `${service}/${version}`,
  region: 'Europe',
  survives: 'a region',
});
