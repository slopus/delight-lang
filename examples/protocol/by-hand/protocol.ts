import { field, list, optional, record, text, type Type, wholeNumber } from './codec.ts';

const person = record({
  personId: field(1, wholeNumber),
  name: field(2, text(80)),
  // 3 is no longer used.
  cursorColour: optional(4, text(20)), // since version 2
});

type Priority = 'first' | 'normal' | 'last';

interface MessageSpec {
  number: number;
  body: Type<any>;
  /** `latest` may be kept apart by a field of the body. */
  arrives: 'all' | 'latest' | 'some';
  forEach?: string;
  perSecond?: number;
  priority?: Priority;
  since?: number;
}

// 16 is no longer used.
export const messages = {
  edit: {
    number: 11,
    body: record({
      basedOnVersion: field(1, wholeNumber),
      position: field(2, wholeNumber),
      removedCharacters: field(3, wholeNumber),
      addedText: field(4, text(2_000)),
    }),
    arrives: 'all',
    perSecond: 20,
    priority: 'first',
  },
  change: {
    number: 12,
    body: record({
      version: field(1, wholeNumber),
      personId: field(2, wholeNumber),
      position: field(3, wholeNumber),
      removedCharacters: field(4, wholeNumber),
      addedText: field(5, text(2_000)),
    }),
    arrives: 'all',
    priority: 'first',
  },
  allSaved: { number: 17, body: record({ version: field(1, wholeNumber) }), arrives: 'all' },
  whoIsHere: { number: 15, body: record({ everyone: field(1, list(200, person)) }), arrives: 'latest' },
  cursor: {
    number: 13,
    body: record({ position: field(1, wholeNumber), selectedCharacters: optional(2, wholeNumber) }),
    arrives: 'latest',
    perSecond: 10,
  },
  someonesCursor: {
    number: 14,
    body: record({
      personId: field(1, wholeNumber),
      position: field(2, wholeNumber),
      selectedCharacters: optional(3, wholeNumber),
    }),
    arrives: 'latest',
    forEach: 'personId',
    perSecond: 100,
  },
  reaction: { number: 18, body: record({ emoji: field(1, text(10)) }), arrives: 'some', perSecond: 5, since: 2 },
  someonesReaction: {
    number: 19,
    body: record({ personId: field(1, wholeNumber), emoji: field(2, text(10)) }),
    arrives: 'some',
    perSecond: 50,
    since: 2,
  },
} satisfies Record<string, MessageSpec>;

interface RequestSpec {
  number: number;
  body: Type<any>;
  answer: Type<any>;
  withinMs: number;
  /** Answered in parts, of which this many may be unread. */
  unreadParts?: number;
  errors: Record<string, { number: number; to?: StageName }>;
  priority?: Priority;
}

const nothing = record({});

export const requests = {
  signIn: {
    number: 1,
    body: record({ token: field(1, text(2_000)), name: field(2, text(80)) }),
    answer: record({ personId: field(1, wholeNumber) }),
    withinMs: 5_000,
    errors: { wrongToken: { number: 1, to: 'closed' }, tooManyPeople: { number: 2 } },
  },
  openDocument: {
    number: 2,
    body: record({ documentId: field(1, text(40)) }),
    answer: record({ version: field(1, wholeNumber), content: field(2, text(100_000)) }),
    withinMs: 5_000,
    errors: { noSuchDocument: { number: 1 }, notAllowed: { number: 2 } },
  },
  readHistory: {
    number: 3,
    body: record({ oldestVersion: field(1, wholeNumber) }),
    answer: record({
      version: field(1, wholeNumber),
      personId: field(2, wholeNumber),
      content: field(3, text(100_000)),
    }),
    withinMs: 5_000,
    unreadParts: 8,
    errors: { historyIsGone: { number: 1 } },
    priority: 'last',
  },
  closeDocument: { number: 4, body: nothing, answer: nothing, withinMs: 5_000, errors: {} },
  leave: { number: 5, body: nothing, answer: nothing, withinMs: 5_000, errors: {} },
} satisfies Record<string, RequestSpec>;

export type StageName = 'greeting' | 'signedIn' | 'live' | 'closing' | 'closed';
export type Side = 'client' | 'server';

/** What each side may do, and the stage it leads to. Only the client asks. */
interface StageSpec {
  asks: { [N in RequestName]?: StageName | null };
  client: { [N in MessageName]?: null };
  server: { [N in MessageName]?: StageName | null };
  closesAfterMs?: number;
}

export const stages = {
  greeting: { asks: { signIn: 'signedIn' }, client: {}, server: {}, closesAfterMs: 10_000 },
  signedIn: { asks: { openDocument: 'live', leave: 'closed' }, client: {}, server: {}, closesAfterMs: 600_000 },
  live: {
    asks: { readHistory: null, closeDocument: 'signedIn', leave: 'closing' },
    client: { edit: null, cursor: null, reaction: null },
    server: { change: null, whoIsHere: null, someonesCursor: null, someonesReaction: null },
  },
  closing: { asks: {}, client: {}, server: { change: null, allSaved: 'closed' }, closesAfterMs: 10_000 },
  closed: { asks: {}, client: {}, server: {} },
} satisfies Record<StageName, StageSpec>;

export const limits = {
  versions: { lowest: 1, highest: 2 },
  messageBytes: 500_000,
  unconfirmed: 64,
  aliveMs: 15_000,
  lostMs: 45_000,
  retry: { waitMs: 1_000, maxWaitMs: 30_000, sooner: 0.5, times: 20 },
  resumeWithinMs: 300_000,
  waiting: 1_000,
};

export type MessageName = keyof typeof messages;
export type RequestName = keyof typeof requests;
export type PartsRequest = 'readHistory';
export type Body<N extends MessageName> = (typeof messages)[N]['body'] extends Type<infer T> ? T : never;
export type Question<N extends RequestName> = (typeof requests)[N]['body'] extends Type<infer T> ? T : never;
export type Answer<N extends RequestName> = (typeof requests)[N]['answer'] extends Type<infer T> ? T : never;
export type ErrorName = { [N in RequestName]: keyof (typeof requests)[N]['errors'] }[RequestName];

type SentBy<S extends Side> = { [K in StageName]: keyof (typeof stages)[K][S] & MessageName }[StageName];
export type MessageFrom<S extends Side> = { [N in SentBy<S>]: { name: N; body: Body<N> } }[SentBy<S>];

export const messageSpec = (name: MessageName): MessageSpec => messages[name];
export const requestSpec = (name: RequestName): RequestSpec => requests[name];
export const stageSpec = (name: StageName): StageSpec => stages[name];

const named = <N extends string>(specs: Record<N, { number: number }>) =>
  new Map((Object.keys(specs) as N[]).map((name) => [specs[name].number, name]));
export const messageNames = named(messages);
export const requestNames = named(requests);
