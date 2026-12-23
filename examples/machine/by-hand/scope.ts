export interface Retry {
  times: number;
  waitMs: number;
  maxWaitMs: number;
}

/** Timers and tasks that must not outlive the state that started them. */
export class Scope {
  #controller = new AbortController();

  end(): void {
    this.#controller.abort();
    this.#controller = new AbortController();
  }

  after(ms: number, then: () => void): void {
    const timer = setTimeout(then, ms);
    this.#controller.signal.addEventListener('abort', () => clearTimeout(timer));
  }

  run<T>(
    task: (signal: AbortSignal) => Promise<T>,
    ok: (result: T) => void,
    failed: () => void,
    retry: Retry = { times: 0, waitMs: 0, maxWaitMs: 0 },
  ): void {
    const { signal } = this.#controller;
    const attempt = (left: number, waitMs: number): void => {
      task(signal).then(
        (result) => {
          if (!signal.aborted) ok(result);
        },
        () => {
          if (signal.aborted) return;
          if (left === 0) failed();
          else this.after(waitMs, () => attempt(left - 1, Math.min(waitMs * 2, retry.maxWaitMs)));
        },
      );
    };
    attempt(retry.times, retry.waitMs);
  }
}

export type Stop = () => void;

/** Keeps running exactly the activities that are wanted. */
export class Activities {
  readonly #running = new Map<string, Stop>();

  sync(wanted: Record<string, () => Stop>): void {
    for (const [name, stop] of [...this.#running].reverse()) {
      if (name in wanted) continue;
      this.#running.delete(name);
      stop();
    }
    for (const [name, start] of Object.entries(wanted)) {
      if (!this.#running.has(name)) this.#running.set(name, start());
    }
  }
}
