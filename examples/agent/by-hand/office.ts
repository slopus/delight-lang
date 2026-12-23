import { createHmac, timingSafeEqual } from 'node:crypto';

import { Journal } from './engine/journal.ts';
import { Requests } from './engine/requests.ts';
import { type Fields, problem } from './engine/shape.ts';
import { seconds } from './engine/time.ts';
import type { Policies, Start, World } from './engine/types.ts';
import { longConversation } from './knowledge.ts';
import { cautious, everyday, guards } from './safety.ts';
import { coordinatorWith } from './team.ts';
import { type Tools, toolsOf, type Services } from './tools.ts';

export const policies: Policies = {
  guards,
  conversation: longConversation,
  modelRetry: { tries: 5, waitFirst: seconds(2), waitAtMost: seconds(10) },
  toolRetry: { tries: 3, waitFirst: seconds(1), waitAtMost: seconds(4) },
};

const FAILED_BOOKING: Fields = { route: 'text', error: 'text' };

/** What sets the team to work: messages, the clock and web calls. */
export class Office {
  private readonly requests: Requests;
  private readonly secret: string;
  private readonly aRequest: Start;
  private readonly morningCheck: Start;
  private readonly failedBooking: Start;

  constructor(journal: Journal, world: World, services: Services, secret: string, tools: Tools = toolsOf(services)) {
    const shared = { agent: coordinatorWith(tools), reportsIn: 'ferry-site' };
    this.secret = secret;
    this.aRequest = { ...shared, name: 'a request', mode: everyday };
    this.morningCheck = {
      ...shared,
      name: 'the morning check',
      mode: everyday,
      task: "Look at last night's errors, and fix what you can.",
      oneAtATime: { others: 'skip' },
    };
    this.failedBooking = {
      ...shared,
      name: 'a failed booking',
      mode: cautious,
      fromStrangers: true,
      task: 'Find out why this booking failed, and fix it.',
      oneAtATime: { per: 'route', others: 'wait' },
    };
    const starts = [this.aRequest, this.morningCheck, this.failedBooking];
    this.requests = new Requests({ journal, world, policies }, starts);
  }

  /** Goes on with what was under way when the system stopped. */
  resume(): Promise<void> {
    return this.requests.resume();
  }

  async message(channel: string, text: string): Promise<void> {
    if (channel === 'ferry-site') await this.requests.begin(this.aRequest, { text });
  }

  /** Call it once a minute. */
  async minute(now: Date): Promise<void> {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Pacific/Auckland',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(now);
    const part = (type: string) => parts.find((p) => p.type === type)!.value;
    if (`${part('hour')}:${part('minute')}` !== '07:00' || ['Sat', 'Sun'].includes(part('weekday'))) return;
    await this.requests.begin(this.morningCheck, {});
  }

  /** Answers with an HTTP status at once; the work goes on. */
  webCall(path: string, body: string, signature: string): number {
    if (path !== '/hooks/failed-booking') return 404;
    const expected = createHmac('sha256', this.secret).update(body).digest();
    const given = Buffer.from(signature, 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 401;
    let brought: Record<string, string>;
    try {
      brought = JSON.parse(body);
    } catch {
      return 400;
    }
    if (typeof brought !== 'object' || brought === null || problem(FAILED_BOOKING, brought)) return 400;
    void this.requests.begin(this.failedBooking, brought);
    return 202;
  }
}
