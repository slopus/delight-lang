// The connection to the server: one feed of events, and one read of everything to start from.

import { assign, begin, type Context, type Part, type Request } from './runtime.ts';

export interface Feed {
  connection: 'connecting' | 'live' | 'draining' | 'offline';
  /** The last event that is in this state. */
  cursor: string | null;
  /** Everything was read, and nothing was missed since. */
  current: boolean;
  /** Why it could not be read. */
  error: string | null;
}

export type FeedAction = { type: 'connected'; at: string } | { type: 'disconnected' } | { type: 'draining' } | { type: 'lost'; at: string };

export function feed<S extends Feed>(name: string, o: { request: () => Request; puts: string[]; draining: string[]; done: (c: Context<S>, answer: any) => void }): Part<S> {
  const draining = (c: Context<S>) => assign(c, 'connection', 'draining');
  return {
    initial: { connection: 'connecting', cursor: null, current: false, error: null } as Partial<S>,
    actions: {
      connected(c, { at }: { at: string }) {
        assign(c, 'connection', 'live');
        if (c.state.cursor !== null) return;
        assign(c, 'cursor', at);
        begin(c, name, []);
      },
      disconnected: (c) => assign(c, 'connection', 'offline'),
      draining,
      /** The server no longer has the events after `cursor`, or another one answers: read everything again. */
      lost(c, { at }: { at: string }) {
        assign(c, 'cursor', at);
        assign(c, 'current', false);
        begin(c, name, []);
        for (const part of c.program.parts) part.lost?.(c);
      },
    },
    events: o.draining.map((type) => [type, { run: draining }]),
    work: {
      [name]: {
        kind: 'read',
        request: o.request,
        puts: o.puts,
        replay: 'top',
        done(c, answer) {
          const after = c.program.parts.flatMap((p) => p.replacing?.(c) ?? []);
          o.done(c, answer);
          for (const run of after) run();
          assign(c, 'current', true);
          assign(c, 'error', null);
        },
        failed: (c, problem) => assign(c, 'error', problem.message),
      },
    },
  };
}

/** One value that is read whole, and read again when an event says that it changed. */
export function value<S>(field: string, o: { request: () => Request; of: (answer: any) => unknown; on: string[] }): Part<S> {
  const name = `read ${field}`;
  return {
    initial: { [field]: null } as Partial<S>,
    events: o.on.map((type) => [type, { run: (c) => begin(c, name, []) }]),
    work: { [name]: { kind: 'read', request: o.request, puts: [], done: (c, answer) => assign(c, field, o.of(answer)) } },
  };
}
