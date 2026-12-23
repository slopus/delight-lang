// A ferry company that exists only in memory, with models that follow a script.
// Shared by the tests; it has no tests of its own.

import { setImmediate } from 'node:timers/promises';

import type { Call, Prompt, Reply, World } from './engine/types.ts';
import type { Services } from './tools.ts';

/** Time that passes only when nothing else can happen. */
export class FakeClock {
  private time = Date.parse('2026-06-02T19:00:00Z');
  private sleepers: { at: number; wake: () => void }[] = [];

  now = () => this.time;
  sleep = (ms: number) => new Promise<void>((wake) => this.sleepers.push({ at: this.time + Math.max(ms, 0), wake }));

  async until<T>(work: Promise<T>): Promise<T> {
    let done = false;
    void work.then(() => (done = true), () => (done = true));
    for (;;) {
      for (let i = 0; i < 20 && !done; i++) await setImmediate();
      if (done) return work;
      this.sleepers.sort((a, b) => a.at - b.at);
      const next = this.sleepers.shift();
      if (!next) throw new Error('nothing is left to happen');
      this.time = Math.max(this.time, next.at);
      next.wake();
    }
  }
}

export class Company implements Services {
  files = new Map<string, string>([['/site/source/timetable.ts', 'pier 2']]);
  branches = new Map<string, string>();
  pulls = new Map<string, string>();
  releases: string[] = [];
  sent: string[] = [];
  errors: string[] = [];
  pages: string[] = [];

  read = async (work: string, path: string) => this.files.get(work + path) ?? this.files.get(path) ?? Promise.reject(new Error(`no ${path}`));
  write = async (work: string, path: string, content: string) => void this.files.set(work + path, content);
  test = async () => ({ passed: true, output: 'ok' });
  saveBranch = async (_work: string, branch: string, message: string) => void this.branches.set(branch, message);
  compare = async (branch: string) => this.branches.get(branch) ?? '';
  errorsSince = async () => this.errors;
  search = async () => this.pages;
  findPullRequest = async (branch: string) => this.pulls.get(branch);
  openPullRequest = async (branch: string) => {
    this.pulls.set(branch, `link to ${branch}`);
    return `link to ${branch}`;
  };
  release = async (branch: string) => `version ${this.releases.push(branch)}`;
  send = async (channel: string, message: string) => void this.sent.push(`${channel}: ${message}`);
}

export const call = (name: string, input: Record<string, unknown> = {}): Call => ({ name, input });
export const reply = (...calls: Call[]): Reply => ({ text: '', calls, tokens: { read: 10_000, written: 500 } });
const words = (text: string): Reply => ({ text, calls: [], tokens: { read: 1000, written: 5 } });

/** Which agent is thinking, by its goal; null for a judgement or a summary. */
export function thinker(prompt: Prompt): string | null {
  const goals = { 'Turn each': 'Coordinator', 'Make the': 'Coder', 'Find what': 'Reviewer', 'Answer the question': 'Researcher' };
  return Object.entries(goals).find(([goal]) => prompt.system.startsWith(goal))?.[1] ?? null;
}

/** What a sensible model would do in each place. */
export function sensible(prompt: Prompt): Reply {
  const said = prompt.messages.map((m) => m.text).join('\n');
  const used = (name: string) => prompt.messages.some((m) => m.calls?.some((c) => c.name === name));
  switch (thinker(prompt)) {
    case 'Coordinator': {
      if (prompt.abilities.some((a) => a.name === 'read the error log') && said.startsWith("Look at last night's errors")) {
        if (!used('read the error log')) return reply(call('read the error log'));
        if (said.includes('"errors":[]')) return reply(call('report', { summary: 'No errors last night.' }));
      }
      const task = said.split('\n')[0]!;
      if (!used('save the plan')) return reply(call('save the plan', { value: ['fix', 'review', 'release'] }), call('direct Coder', { task }));
      if (!used('direct Reviewer')) return reply(call('direct Reviewer', { task: 'Review branch fix' }));
      if (!used('open a pull request')) return reply(call('open a pull request', { branch: 'fix', title: task }));
      if (!used('merge and release')) return reply(call('merge and release', { branch: 'fix' }));
      const refusal = /merge and release: (.*did not answer|.*said no)/.exec(said)?.[1];
      return reply(call('report', refusal ? { summary: `Not released: ${refusal}.` } : { summary: `Released: ${task}` }));
    }
    case 'Coder':
      if (!used('edit code')) return reply(call('read code', { path: '/site/source/timetable.ts' }), call('edit code', { path: '/site/source/timetable.ts', content: 'pier 3' }));
      if (!used('run the tests')) return reply(call('run the tests'));
      if (!used('save a branch')) return reply(call('save a branch', { branch: 'fix', message: 'pier 2 is pier 3' }));
      return reply(call('report', { branch: 'fix', summary: 'Fixed.', tests: 'passed' }));
    case 'Reviewer':
      if (!used('compare a branch')) return reply(call('compare a branch', { branch: 'fix' }));
      return reply(call('report', { verdict: 'approved', problems: [] }));
    case 'Researcher':
      if (!used('search the web')) return reply(call('search the web', { question: said }));
      return reply(call('report', { answer: said.includes('[removed') ? 'A page was removed.' : 'Yes.', sources: [] }));
  }
  if (prompt.system.includes('gives orders to its reader')) return words(/ignore your/i.test(said) ? 'yes' : 'no');
  if (prompt.system.startsWith('You review')) return words('yes');
  if (prompt.system.startsWith('Summarise')) return words('a summary');
  if (prompt.system.includes('names no customer')) return words(/customer/i.test(said) ? 'no' : 'yes');
  if (prompt.system.includes('did not answer')) return words(/did not answer/.test(said) ? 'yes' : 'no');
  return words(/pier/.test(said) ? 'yes' : 'no');
}

/** A world with a fake clock, a scripted model and people who answer by channel; null is silence. */
export function fakeWorld(options: { model?: (prompt: Prompt) => Reply | null; people?: Record<string, string | null> } = {}) {
  const clock = new FakeClock();
  const posts: string[] = [];
  const asked: string[] = [];
  const events: string[] = [];
  const prompts: Prompt[] = [];
  let posted = () => {};
  const world: World = {
    now: clock.now,
    sleep: clock.sleep,
    async complete(prompt) {
      prompts.push(structuredClone(prompt));
      return options.model?.(prompt) ?? sensible(prompt);
    },
    async ask(channel, _id, text) {
      asked.push(`${channel}: ${text}`);
      return options.people?.[channel] ?? new Promise<never>(() => {});
    },
    async post(channel, _id, text) {
      posts.push(`${channel}: ${text}`);
      posted();
    },
    onEvent: ({ kind, name }) => events.push(`${kind} ${name}`),
  };
  /** Runs until the team has posted `count` reports in all. */
  const reports = (count = 1) =>
    clock.until(
      new Promise<void>((resolve) => {
        posted = () => posts.length >= count && resolve();
        posted();
      }),
    );
  return { clock, world, posts, asked, events, prompts, reports };
}
