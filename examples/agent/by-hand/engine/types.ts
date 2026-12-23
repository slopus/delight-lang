import type { Fields, Values } from './shape.ts';
import type { Clock, Retry } from './time.ts';

export interface Model {
  runsOn: string;
  effort: 'low' | 'medium' | 'high';
  fits: number;
  dollarsPerMillion: { read: number; written: number };
  ifItFails?: Model;
}

export interface Person {
  name: string;
  reachedIn: string;
  ifSilent: { after: number; ask?: Person };
}

export interface Reviewer {
  name: string;
  model: Model;
  policy: string[];
  ifUnsure: Person;
}

export type Changes = 'nothing' | 'files' | 'outside';
export type Agreement = { approvalBy: Person } | { reviewBy: Reviewer };

export interface Workplace {
  read: string[];
  write: string[];
  visit: string[] | 'anywhere';
}

/** Where a call is made: each piece of work has its own copy of the files. */
export interface Place {
  work: string;
  workplace: Workplace;
}

export type Recovery<Input> =
  | 'repeat'
  | { askWhether: Person }
  | { find: Tool; with: (input: Input) => Record<string, unknown> };

export interface Tool<Takes extends Fields = Fields, Gives extends Fields = Fields> {
  name: string;
  about: string;
  changes: Changes;
  fromStrangers?: boolean;
  needs?: (input: Values<Takes>) => Agreement[];
  stopsAfter?: number;
  takes: Takes;
  gives: Gives;
  ifInterrupted?: Recovery<Values<Takes>>;
  run(input: Values<Takes>, place: Place): Promise<Values<Gives>>;
}

export interface Question {
  title: string;
  person: Person;
  takes: Fields;
  ifSilent: { after: number; answer: string };
}

export interface Memory {
  name: string;
  keeps: Fields[string];
  lasts: 'one request' | 'forever';
  seen: 'always' | 'by searching';
}

export interface Situation {
  directed: boolean;
  start: string;
  percentOfLimit: number;
}

export interface Instructions {
  onlyWhen?: (now: Situation) => boolean;
  says: string[];
  includes?: Instructions[];
}

export interface Agent {
  name: string;
  goal: string;
  model: Model;
  workplace: Workplace;
  mayChange: Changes;
  directs?: { agent: Agent; atOnce: number }[];
  levels?: number;
  tools: Tool[];
  questions?: Question[];
  instructions: Instructions[];
  memories: Memory[];
  reports: Fields;
  limits: {
    helpersIncluded?: boolean;
    dollars?: number;
    time?: number;
    approval?: { by: Person; everyDollars: number };
  };
}

export type Mode = (changes: Changes) => Agreement[];

export interface Guard {
  watches: 'everything' | 'strangers';
  finds: { textStartingWith: string } | { model: Model; whether: string };
}

export interface Start {
  name: string;
  agent: Agent;
  mode: Mode;
  reportsIn: string;
  fromStrangers?: boolean;
  task?: string;
  oneAtATime?: { per?: string; others: 'wait' | 'skip' };
}

export interface Policies {
  guards: Guard[];
  conversation: { atPercent: number; model: Model; keep: Kept[]; keepLast: number };
  modelRetry: Retry;
  toolRetry: Retry;
}

export type Kept = 'approval' | 'answer' | 'report';

export interface Message {
  from: 'agent' | 'team';
  text: string;
  calls?: Call[];
  kept?: Kept;
}

export interface Call {
  name: string;
  input: Record<string, unknown>;
}

export interface Ability {
  name: string;
  about: string;
  takes: Fields;
}

export interface Prompt {
  model: string;
  effort: Model['effort'];
  system: string;
  messages: Message[];
  abilities: Ability[];
}

export interface Reply {
  text: string;
  calls: Call[];
  tokens: { read: number; written: number };
}

export interface Event {
  kind: 'direct' | 'use' | 'ask';
  name: string;
}

/** What the engine needs from outside. Asking and posting twice with one id has the effect of once. */
export interface World extends Clock {
  complete(prompt: Prompt): Promise<Reply>;
  ask(channel: string, id: string, text: string): Promise<string>;
  post(channel: string, id: string, text: string): Promise<void>;
  onEvent?(event: Event): void;
}

export type Report = { report: Record<string, unknown> } | { stopped: string };
