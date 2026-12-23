// Runs the reducer: gives it what happens, and does what it asks for. A UI reads `state()` and
// calls `act`; `server` is the only thing that touches the network.

import { type Action, initial, type Input, reduce, type Snapshot, type State } from './generated/sync.ts';
import type { Effect, FeedEvent, Problem, Request } from './generator/runtime.ts';

/** One item of the feed, as the desktop's client gives them (`HappyAgentClient.updates`). */
export type Update =
  | { kind: 'connected' | 'state_lost' | 'draining'; cursor: string }
  | { kind: 'daemon_started'; cursor: string; replaced: boolean }
  | { kind: 'disconnected' }
  | { kind: 'event'; event: FeedEvent };

export interface Server {
  /** Answers with the JSON, or throws a `Refused` when asking again is no use, or anything else to be asked again. */
  request(request: Request, signal: AbortSignal): Promise<unknown>;
  updates(signal: AbortSignal): AsyncIterable<Update>;
}

export class Refused extends Error implements Problem {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const FIRST_RETRY_MS = 250;
const LAST_RETRY_MS = 30_000;

export interface Sync {
  state(): State;
  act(action: Action): void;
  /** Calls `listener` after each change. The result stops it. */
  subscribe(listener: (state: State) => void): () => void;
  close(): void;
}

export function connect(server: Server, from: Snapshot = initial): Sync {
  let snapshot = from;
  const listeners = new Set<(state: State) => void>();
  const running = new Map<string, AbortController>();
  const closed = new AbortController();

  function take(input: Input): void {
    if (closed.signal.aborted) return;
    const before = snapshot.state;
    const { next, effects } = reduce(snapshot, input, Date.now());
    snapshot = next;
    for (const effect of effects) perform(effect);
    if (next.state !== before) for (const listener of [...listeners]) listener(next.state);
  }

  function perform(effect: Effect): void {
    const { id } = effect;
    if (effect.kind === 'cancel') {
      running.get(id)?.abort();
      running.delete(id);
      return;
    }
    const controller = new AbortController();
    running.set(id, controller);
    const signal = AbortSignal.any([controller.signal, closed.signal]);
    const end = (input: Input) => {
      if (signal.aborted) return;
      running.delete(id);
      take(input);
    };
    if (effect.kind === 'timer') void pause(effect.ms, signal).then(() => end({ kind: 'elapsed', id }));
    else
      void ask(effect.request, signal).then(
        (value) => end({ kind: 'done', id, value }),
        (problem: Refused) => end({ kind: 'failed', id, problem: { message: problem.message, status: problem.status } }),
      );
  }

  /** Asks until there is an answer. A write carries its ID, so asking twice does it once. */
  async function ask(request: Request, signal: AbortSignal): Promise<unknown> {
    for (let ms = FIRST_RETRY_MS; ; ms = Math.min(ms * 2, LAST_RETRY_MS)) {
      try {
        return await server.request(request, signal);
      } catch (e) {
        if (e instanceof Refused || signal.aborted) throw e;
        await pause(ms, signal);
      }
    }
  }

  async function follow(): Promise<void> {
    for await (const u of server.updates(closed.signal)) {
      if (u.kind === 'event') take({ kind: 'event', event: u.event });
      else if (u.kind === 'connected') act({ type: 'connected', at: u.cursor });
      else if (u.kind === 'state_lost' || (u.kind === 'daemon_started' && u.replaced)) act({ type: 'lost', at: u.cursor });
      else if (u.kind === 'draining') act({ type: 'draining' });
      else if (u.kind === 'disconnected') act({ type: 'disconnected' });
    }
  }

  const act = (action: Action) => take({ kind: 'action', action });
  void follow();
  return {
    state: () => snapshot.state,
    act,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => closed.abort(),
  };
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), done()), { once: true });
  });
}
