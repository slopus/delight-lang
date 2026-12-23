import { type Fields, problem } from './shape.ts';
import { retry, within } from './time.ts';
import type { Ability, Call, Memory, Message, Question, Tool } from './types.ts';
import { agree, askPerson, askYesNo, type Engine, guarded, step, type Work } from './work.ts';
import { startHelper } from './agent.ts';

interface Doable extends Ability {
  run(key: string, input: Record<string, unknown>): Promise<Message[]>;
}

const say = (text: string, kept?: Message['kept']): Message => ({ from: 'team', text, ...(kept && { kept }) });

export function abilitiesOf(engine: Engine, work: Work): Doable[] {
  const { agent } = work;
  const top = work.above ? work.start.agent : agent;
  return [
    ...agent.tools.map((tool) => useTool(engine, work, tool)),
    ...(agent.questions ?? []).map((question) => askQuestion(engine, question)),
    ...agent.memories.flatMap((memory) => useMemory(engine, work, memory)),
    ...(work.depth < (top.levels ?? 0) ? (agent.directs ?? []) : []).map(({ agent: helper, atOnce }) => ({
      name: `direct ${helper.name}`,
      about: helper.goal,
      takes: { task: 'text' } satisfies Fields,
      async run(key: string, input: Record<string, unknown>) {
        const busy = [...work.helpers.values()].filter((h) => h.agent === helper).length;
        if (busy >= atOnce) return [say(`${helper.name} is busy. Wait for a report.`)];
        startHelper(engine, work, helper, key, input['task'] as string);
        return [say(`${helper.name} has started.`)];
      },
    })),
  ];
}

export async function perform(engine: Engine, work: Work, key: string, call: Call): Promise<Message[]> {
  const ability = abilitiesOf(engine, work).find((a) => a.name === call.name);
  if (!ability) return [say(`There is no \`${call.name}\`.`)];
  const wrong = problem(ability.takes, call.input);
  return wrong ? [say(`${call.name}: ${wrong}.`)] : ability.run(key, call.input);
}

function useTool(engine: Engine, work: Work, tool: Tool): Doable {
  const { name, about, takes } = tool;
  return {
    name,
    about,
    takes,
    async run(key, input) {
      const messages: Message[] = [];
      const what = `${work.agent.name} wants to ${name}: ${JSON.stringify(input)}`;
      for (const agreement of [...(tool.needs?.(input) ?? []), ...work.start.mode(tool.changes)]) {
        const { yes, why } = await agree(engine, work, `${key}/agree`, agreement, what);
        messages.push(say(`${name}: ${why}.`, 'approval'));
        if (!yes) return messages;
      }
      const result = await step(engine, work, key, async (pay, interrupted) => {
        const given = await carryOut(engine, work, key, tool, input, interrupted);
        return guarded(engine, given, tool.fromStrangers ?? false, pay);
      });
      return [...messages, say(`${name}: ${JSON.stringify(result)}`)];
    },
  };
}

async function carryOut(engine: Engine, work: Work, key: string, tool: Tool, input: Record<string, unknown>, interrupted: boolean) {
  const { world, policies } = engine;
  const place = { work: work.id, workplace: work.agent.workplace };
  const once = () => {
    world.onEvent?.({ kind: 'use', name: tool.name });
    return within(world, tool.stopsAfter, tool.run(input, place));
  };
  try {
    const recovery = interrupted ? tool.ifInterrupted : undefined;
    if (typeof recovery === 'object' && 'find' in recovery) {
      const found = await recovery.find.run(recovery.with(input), place);
      if (Object.values(found).some((value) => value !== undefined)) return found;
    } else if (typeof recovery === 'object') {
      const question = `The system restarted. Did this happen? ${tool.name} ${JSON.stringify(input)}`;
      const { yes, silent } = await askYesNo(engine, `${key}/happened`, recovery.askWhether, question);
      if (yes) return { happened: true, note: 'It is done, but its result was lost.' };
      if (silent) return { failed: 'Nobody knows whether it happened. It was not repeated.' };
    }
    return await (tool.changes === 'nothing' ? retry(world, policies.toolRetry, once) : once());
  } catch (error) {
    return { failed: (error as Error).message };
  }
}

function askQuestion(engine: Engine, { title, person, takes, ifSilent }: Question): Doable {
  return {
    name: `ask ${title}`,
    about: `Asks ${person.name}.`,
    takes,
    async run(key, input) {
      if (engine.journal.get(`${key}/until`) === undefined) engine.world.onEvent?.({ kind: 'ask', name: title });
      const answer = await askPerson(engine, key, person, `${title} ${JSON.stringify(input)}`, ifSilent.after);
      return [say(answer === null ? `${person.name} did not answer. ${ifSilent.answer}` : `${person.name}: ${answer}`, 'answer')];
    },
  };
}

/** Where a memory is kept: one request has its own. */
export function shelf(work: Work, { name, lasts }: Memory): string {
  return `memory/${name}/${lasts === 'forever' ? '' : `${work.request}/`}`;
}

function useMemory({ journal }: Engine, work: Work, memory: Memory): Doable[] {
  const { name, keeps, seen } = memory;
  const place = shelf(work, memory);
  const search: Doable = {
    name: `search ${name}`,
    about: `Finds what was saved in ${name}.`,
    takes: { words: 'text' },
    async run(key, input) {
      const words = (input['words'] as string).toLowerCase().split(/\s+/);
      const found = await journal.step(key, () =>
        journal.list(place).map(([, value]) => JSON.stringify(value)).filter((text) => words.some((w) => text.toLowerCase().includes(w))),
      );
      return [say(found.join('\n') || 'Nothing was found.')];
    },
  };
  const save: Doable = {
    name: `save ${name}`,
    about: seen === 'always' ? `Replaces ${name}.` : `Adds to ${name}.`,
    takes: { value: keeps },
    async run(key, input) {
      await journal.step(key, () => journal.set(`${place}${seen === 'always' ? 'now' : key}`, input['value']));
      return [say('Saved.')];
    },
  };
  return [...(seen === 'by searching' ? [search] : []), ...(work.agent.mayChange === 'nothing' ? [] : [save])];
}
