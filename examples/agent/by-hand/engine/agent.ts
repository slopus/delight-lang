import { abilitiesOf, perform, shelf } from './abilities.ts';
import { problem } from './shape.ts';
import type { Agent, Instructions, Message, Model, Report, Situation } from './types.ts';
import { askYesNo, chain, type Engine, guarded, step, think, type Work } from './work.ts';

export function startHelper(engine: Engine, above: Work, agent: Agent, key: string, task: string): void {
  if (engine.journal.get(`${key}/began`) === undefined) engine.world.onEvent?.({ kind: 'direct', name: agent.name });
  const { start, request } = above;
  const report = runAgent(engine, { id: key, agent, start, request, above, depth: above.depth + 1 }, task);
  above.helpers.set(key, { agent, report });
}

export async function runAgent(
  engine: Engine,
  about: Pick<Work, 'id' | 'agent' | 'start' | 'request' | 'above' | 'depth'>,
  task: string,
): Promise<Report> {
  const { journal, world } = engine;
  const began = await journal.step(`${about.id}/began`, () => world.now());
  const messages: Message[] = [{ from: 'team', text: task }];
  const work: Work = { ...about, began, messages, dollars: 0, size: 0, helpers: new Map(), over: false };
  try {
    for (let turn = 1; ; turn++) {
      const report = await takeTurn(engine, work, `${work.id}/${turn}`);
      if (report) return report;
    }
  } catch (error) {
    return { stopped: (error as Error).message };
  } finally {
    work.over = true;
  }
}

async function takeTurn(engine: Engine, work: Work, key: string): Promise<Report | null> {
  const stopped = await engine.journal.step(`${key}/limits`, () => limitReached(engine, work));
  if (stopped) return { stopped };
  await shorten(engine, work, key);

  const reply = await step(engine, work, key, async (pay) => {
    const abilities = [
      ...abilitiesOf(engine, work).map(({ name, about, takes }) => ({ name, about, takes })),
      { name: 'report', about: 'Finishes the work.', takes: work.agent.reports },
    ];
    const prompt = { system: systemPrompt(engine, work), messages: work.messages, abilities };
    return guarded(engine, await think(engine, work.agent.model, prompt, pay), false, pay);
  });
  work.size = reply.size;
  work.messages.push({ from: 'agent', text: reply.text, calls: reply.calls });

  for (const [i, call] of reply.calls.entries()) {
    if (call.name !== 'report') {
      work.messages.push(...(await perform(engine, work, `${key}.${i + 1}`, call)));
      continue;
    }
    const wrong = problem(work.agent.reports, call.input) ?? (work.helpers.size ? 'your helpers are still at work' : null);
    if (!wrong) return { report: call.input };
    work.messages.push({ from: 'team', text: `Not reported: ${wrong}.` });
  }
  const directed = reply.calls.some(({ name }) => name === 'report' || name.startsWith('direct '));
  if (work.helpers.size && (directed || !reply.calls.length)) await nextReport(engine, work, key);
  else if (!reply.calls.length) work.messages.push({ from: 'team', text: 'Go on, or finish with `report`.' });
  return null;
}

async function nextReport({ journal }: Engine, work: Work, key: string): Promise<void> {
  const waiting = [...work.helpers].map(async ([id, { report }]) => ({ id, report: await report }));
  const { id, report } = await journal.step(`${key}/report`, () => Promise.race(waiting));
  const { name } = work.helpers.get(id)!.agent;
  work.helpers.delete(id);
  work.messages.push({ from: 'team', text: `${name} reports: ${JSON.stringify(report)}`, kept: 'report' });
}

/** Why the work must stop now, or null. */
async function limitReached(engine: Engine, work: Work): Promise<string | null> {
  for (const w of chain(work)) {
    if (w.over) return `${w.agent.name} is no longer at work`;
    const { limits, name } = w.agent;
    if (w !== work && !limits.helpersIncluded) continue;
    if (w.dollars >= (limits.dollars ?? Infinity)) return `${name} spent ${limits.dollars} dollars`;
    if (engine.world.now() - w.began >= (limits.time ?? Infinity)) return `${name} ran out of time`;
    if (!limits.approval) continue;
    const { by, everyDollars } = limits.approval;
    const times = Math.floor(w.dollars / everyDollars);
    if (times === 0) continue;
    const spent = `${name} has spent ${times * everyDollars} dollars. Go on?`;
    const { yes, why } = await askYesNo(engine, `${w.id}/spent/${times}`, by, spent);
    if (!yes) return `${name} may not spend more: ${why}`;
  }
  return null;
}

function systemPrompt({ journal, world }: Engine, work: Work): string {
  const { agent, above, start } = work;
  const { dollars = Infinity, time = Infinity } = agent.limits;
  const now: Situation = {
    directed: above !== null,
    start: start.name,
    percentOfLimit: 100 * Math.max(work.dollars / dollars, (world.now() - work.began) / time),
  };
  const told = (list: Instructions[]): string[] =>
    list.flatMap(({ onlyWhen, says, includes = [] }) => (onlyWhen?.(now) === false ? [] : [...says, ...told(includes)]));
  const remembered = agent.memories
    .filter(({ seen }) => seen === 'always')
    .map((memory) => `${memory.name}: ${JSON.stringify(journal.get(`${shelf(work, memory)}now`) ?? null)}`);
  return [...new Set([agent.goal, ...told(agent.instructions), ...remembered])].join('\n');
}

function smallestFit(model: Model): number {
  return Math.min(model.fits, model.ifItFails ? smallestFit(model.ifItFails) : Infinity);
}

/** Replaces the older part of a long conversation by a summary and the messages that must survive. */
async function shorten(engine: Engine, work: Work, key: string): Promise<void> {
  const { atPercent, model, keep, keepLast } = engine.policies.conversation;
  if (work.size < (smallestFit(work.agent.model) * atPercent) / 100) return;
  const older = work.messages.slice(0, -keepLast);
  if (!older.length) return;
  const system = 'Summarise this conversation for the agent that goes on with it.';
  const summary = await step(engine, work, `${key}/summary`, async (pay) => {
    const { text } = await think(engine, model, { system, messages: older, abilities: [] }, pay);
    return text;
  });
  work.messages = [
    { from: 'team', text: `Summary so far: ${summary}` },
    ...older.filter(({ kept }) => kept && keep.includes(kept)),
    ...work.messages.slice(-keepLast),
  ];
}
