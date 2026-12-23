import { runAgent } from './agent.ts';
import type { Start } from './types.ts';
import { type Engine, guarded } from './work.ts';

interface Request {
  start: string;
  given: Record<string, string>;
}

/** Takes requests in, and finishes each one, also after a restart. */
export class Requests {
  private readonly engine: Engine;
  private readonly starts: Start[];
  private readonly lines = new Map<string, Promise<void>>();

  constructor(engine: Engine, starts: Start[]) {
    this.engine = engine;
    this.starts = starts;
  }

  /** A request with a text of its own gives it as `text`. */
  async begin(start: Start, given: Record<string, string>): Promise<void> {
    if (start.oneAtATime?.others === 'skip' && this.lines.has(line(start, given))) return;
    const { journal } = this.engine;
    const id = `request/${String(journal.list('request/').length + 1).padStart(6, '0')}`;
    journal.set(id, { start: start.name, given } satisfies Request);
    await this.queue(id, start, given);
  }

  async resume(): Promise<void> {
    const { journal } = this.engine;
    const open = journal.list<Request>('request/').filter(([id]) => journal.get(`done/${id}`) === undefined);
    await Promise.all(open.map(([id, { start, given }]) => this.queue(id, this.starts.find((s) => s.name === start)!, given)));
  }

  private async queue(id: string, start: Start, given: Record<string, string>): Promise<void> {
    if (!start.oneAtATime) return this.handle(id, start, given);
    const key = line(start, given);
    const turn = (this.lines.get(key) ?? Promise.resolve()).then(() => this.handle(id, start, given));
    this.lines.set(key, turn);
    await turn.finally(() => {
      if (this.lines.get(key) === turn) this.lines.delete(key);
    });
  }

  private async handle(id: string, start: Start, given: Record<string, string>): Promise<void> {
    const { engine } = this;
    const { journal, world } = engine;
    const words = await journal.step(`task/${id}`, () => guarded(engine, given, start.fromStrangers ?? false, () => {}));
    const { text, ...fields } = words;
    const task = [start.task ?? text, ...Object.entries(fields).map(([name, value]) => `${name}: ${value}`)].join('\n');
    const about = { id: `work/${id}`, agent: start.agent, start, request: id, above: null, depth: 0 };
    const done = await runAgent(engine, about, task);
    const lines = Object.entries('report' in done ? done.report : done).map(([name, value]) => `${name}: ${value}`);
    await world.post(start.reportsIn, id, lines.join('\n'));
    journal.set(`done/${id}`, true);
  }
}

function line(start: Start, given: Record<string, string>): string {
  const per = start.oneAtATime?.per;
  return per === undefined ? start.name : `${start.name}/${given[per]}`;
}
