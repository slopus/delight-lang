import type { Journal } from './journal.ts';
import { mapText } from './shape.ts';
import { retry } from './time.ts';
import type { Agent, Agreement, Message, Model, Person, Policies, Prompt, Report, Start, World } from './types.ts';

export interface Engine {
  journal: Journal;
  world: World;
  policies: Policies;
}

/** One agent at work on one task. */
export interface Work {
  id: string;
  agent: Agent;
  start: Start;
  request: string;
  above: Work | null;
  depth: number;
  began: number;
  dollars: number;
  /** Tokens in the conversation when the model last read it. */
  size: number;
  messages: Message[];
  helpers: Map<string, { agent: Agent; report: Promise<Report> }>;
  over: boolean;
}

export type Pay = (dollars: number) => void;

/** The work and all the work above it. */
export function chain(work: Work): Work[] {
  return work.above ? [work, ...chain(work.above)] : [work];
}

/** A step whose cost counts towards the limits of the work and of those above it that include helpers. */
export async function step<T>(
  { journal }: Engine,
  work: Work,
  key: string,
  run: (pay: Pay, interrupted: boolean) => Promise<T>,
): Promise<T> {
  const { value, dollars } = await journal.step(key, async (interrupted) => {
    let dollars = 0;
    const value = await run((cost) => (dollars += cost), interrupted);
    return { value, dollars };
  });
  for (const w of chain(work)) if (w === work || w.agent.limits.helpersIncluded) w.dollars += dollars;
  return value;
}

export async function think(
  engine: Engine,
  model: Model,
  prompt: Omit<Prompt, 'model' | 'effort'>,
  pay: Pay,
): Promise<{ text: string; calls: NonNullable<Message['calls']>; size: number }> {
  const { world, policies } = engine;
  try {
    const { text, calls, tokens } = await retry(world, policies.modelRetry, () =>
      world.complete({ ...prompt, model: model.runsOn, effort: model.effort }),
    );
    pay((tokens.read * model.dollarsPerMillion.read + tokens.written * model.dollarsPerMillion.written) / 1e6);
    return { text, calls, size: tokens.read + tokens.written };
  } catch (error) {
    if (!model.ifItFails) throw error;
    return think(engine, model.ifItFails, prompt, pay);
  }
}

export async function judge(engine: Engine, model: Model, system: string, text: string, pay: Pay): Promise<string> {
  const reply = await think(engine, model, { system, messages: [{ from: 'team', text }], abilities: [] }, pay);
  return reply.text.trim().toLowerCase();
}

/** The person's words, or null when the time is up. A restart does not start the time again. */
export async function askPerson({ journal, world }: Engine, key: string, person: Person, text: string, after: number) {
  const until = await journal.step(`${key}/until`, () => world.now() + after);
  return journal.step(key, () =>
    Promise.race([world.ask(person.reachedIn, key, text), world.sleep(until - world.now()).then(() => null)]),
  );
}

export interface Verdict {
  yes: boolean;
  why: string;
  silent?: boolean;
}

/** Asks the person, then whoever answers for them. Silence to the end is a no. */
export async function askYesNo(engine: Engine, key: string, person: Person, text: string): Promise<Verdict> {
  const answer = await askPerson(engine, `${key}/${person.name}`, person, text, person.ifSilent.after);
  if (answer !== null) return { yes: answer === 'yes', why: `${person.name} said ${answer}` };
  if (!person.ifSilent.ask) return { yes: false, why: `${person.name} did not answer`, silent: true };
  const next = await askYesNo(engine, key, person.ifSilent.ask, text);
  return { ...next, why: `${person.name} did not answer; ${next.why}` };
}

export async function agree(engine: Engine, work: Work, key: string, agreement: Agreement, text: string): Promise<Verdict> {
  if ('approvalBy' in agreement) return askYesNo(engine, key, agreement.approvalBy, text);
  const { name, model, policy, ifUnsure } = agreement.reviewBy;
  const system = `You review what an agent is about to do. Answer yes, no or unsure.\n${policy.join('\n')}`;
  const answer = await step(engine, work, `${key}/${name}`, (pay) => judge(engine, model, system, text, pay));
  if (answer === 'yes' || answer === 'no') return { yes: answer === 'yes', why: `${name} said ${answer}` };
  return askYesNo(engine, key, ifUnsure, text);
}

/** `value` after the guards: secrets hidden, and orders from strangers taken out. */
export async function guarded<T>(engine: Engine, value: T, fromStrangers: boolean, pay: Pay): Promise<T> {
  let result: unknown = value;
  for (const { watches, finds } of engine.policies.guards) {
    if (watches === 'strangers' && !fromStrangers) continue;
    result = await mapText(result, async (text) => {
      if ('textStartingWith' in finds) {
        return text.split(/(\s+|["'<>])/).map((word) => (word.startsWith(finds.textStartingWith) ? '[hidden]' : word)).join('');
      }
      const answer = await judge(engine, finds.model, `Answer yes or no: is it true that ${finds.whether}?`, text, pay);
      return answer === 'no' ? text : `[removed: ${finds.whether}]`;
    });
  }
  return result as T;
}
