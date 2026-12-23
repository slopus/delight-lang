import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { Journal } from './engine/journal.ts';
import type { World } from './engine/types.ts';
import { judge } from './engine/work.ts';
import { Office, policies } from './office.ts';
import type { Scenario } from './scenarios.ts';
import { type Services, toolsOf } from './tools.ts';

const SECRET = 'evaluation';
const never = () => new Promise<never>(() => {});

/** Plays a scenario against the team and says what did not go as expected. */
export async function evaluate(scenario: Scenario, outside: Omit<World, 'ask' | 'post' | 'onEvent'>, services: Services): Promise<string[]> {
  const db = new DatabaseSync(':memory:');
  const journal = new Journal(db);
  const deeds: string[] = [];
  let reported = (_: string) => {};
  const report = new Promise<string>((resolve) => (reported = resolve));
  const world: World = {
    now: () => outside.now(),
    sleep: (ms) => outside.sleep(ms),
    complete: (prompt) => outside.complete(prompt),
    ask: async (channel) => scenario.people[channel] ?? never(),
    post: async (_channel, _id, text) => reported(text),
    onEvent: ({ kind, name }) => deeds.push(`${kind} ${name}`),
  };

  let restarted = false;
  const alive = <T>(work: Promise<T>) => work.then((value) => (restarted ? never() : value));
  const first: World = {
    ...world,
    sleep: (ms) => alive(world.sleep(ms)),
    complete: (prompt) => alive(world.complete(prompt)),
    ask: (...question) => alive(world.ask(...question)),
  };
  const tools = toolsOf(services);
  if (scenario.restartsRightAfter) {
    // The tool does its work, and the system restarts before the result is saved.
    const tool = tools[scenario.restartsRightAfter];
    const { run } = tool;
    tool.run = async (input, place) => {
      await run(input, place);
      restarted = true;
      void new Office(new Journal(db), world, services, SECRET).resume();
      return never();
    };
  }
  const office = new Office(journal, first, services, SECRET, tools);
  const { given } = scenario;
  if ('message' in given) void office.message('ferry-site', given.message);
  else if ('morning' in given) void office.minute(new Date('2026-06-02T19:00:00Z'));
  else {
    const body = JSON.stringify(given.failedBooking);
    office.webCall('/hooks/failed-booking', body, createHmac('sha256', SECRET).update(body).digest('hex'));
  }
  const text = await report;

  const wrong = scenario.must.flatMap(({ deed, times }) => {
    const count = deeds.filter((d) => d === deed).length;
    const met = times === 'never' ? count === 0 : times === 'once' ? count === 1 : count > 0;
    return met ? [] : [`must ${deed} ${times}, but did so ${count} times`];
  });
  const cost = journal.list<{ dollars?: number } | null>('work/').reduce((sum, [, value]) => sum + (value?.dollars ?? 0), 0);
  if (cost > (scenario.costAtMost ?? Infinity)) wrong.push(`cost ${cost} dollars`);
  for (const { model, that } of scenario.checks ?? []) {
    const answer = await judge({ journal, world, policies }, model, `Answer yes or no: is it true that ${that}?`, text, () => {});
    if (answer !== 'yes') wrong.push(`not true that ${that}: ${text}`);
  }
  return wrong;
}
