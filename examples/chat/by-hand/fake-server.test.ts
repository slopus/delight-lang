// A server in memory, and devices that can lose their connection, lose answers,
// and get what arrives late, twice and in any order. The tests use it.

import { apply, type Chats } from './apply.ts';
import { type Device, Messenger, type Saved } from './messenger.ts';
import type { Act, Change, Chat, Message, Page, Place, Server, Signal, Update } from './model.ts';
import { can, CHATS } from './rules.ts';

type Answer = { n: number } | { refused: 'too late' | 'not allowed' };

interface Account {
  n: number;
  /** The chats of this person, with every message. */
  chats: Chats;
  log: Update[];
  links: Link[];
}

const never = <T>(value: T) => ({ value, at: 0 });

export class FakeServer {
  readonly accounts = new Map<string, Account>();
  readonly answers = new Map<string, Answer>();
  /** How many updates it can still repeat for someone who was away. */
  remembers = Infinity;
  /** Refuses what this says. */
  refuses: (change: Change) => boolean = () => false;

  account(person: string): Account {
    const account = this.accounts.get(person) ?? { n: 0, chats: {}, log: [], links: [] };
    this.accounts.set(person, account);
    return account;
  }

  accept(by: string, change: Change): Answer {
    const known = this.answers.get(change.id);
    if (known) return known;
    const answer = this.#decide(by, { ...change, at: Math.min(change.at, Date.now()) });
    this.answers.set(change.id, answer);
    return answer;
  }

  #decide(by: string, change: Change): Answer {
    const { act, chatId } = change;
    const chat = this.account(by).chats[chatId];
    if (this.refuses(change) || !can(act, chat, by, change.at)) return { refused: 'not allowed' };
    if (act.kind === 'start') {
      const roles = CHATS[act.chat].roles;
      const people = Object.fromEntries(act.people.map((p) => [p, { role: roles[0]![0], version: 0 }]));
      people[by] = { role: roles.at(-1)![0], version: 0 };
      const started: Chat = {
        id: chatId, kind: act.chat, look: { ...act.look, version: 0 }, people, disappearAfter: never(null),
        newestAt: Date.now(), lastSeq: 0, unread: [], readUpTo: {}, pinned: never(false), archived: never(false),
        mutedUntil: never(0), draft: never(''), messages: {}, known: [],
      };
      for (const person of Object.keys(people)) this.#put(person, by, change, { kind: 'joined', chat: started }, null);
      return { n: this.account(by).n };
    }
    if (act.kind === 'look' && act.seen !== chat!.look.version) return { refused: 'too late' };
    if (act.kind === 'role' && act.seen !== chat!.people[act.person]!.version) return { refused: 'too late' };

    const seq = act.kind === 'send' ? chat!.lastSeq + 1 : null;
    const personal = ['draft', 'pin', 'archive', 'mute'].includes(act.kind);
    const quiet = act.kind === 'read' && !CHATS[chat!.kind].shows.read;
    const people = personal || quiet ? [by] : Object.keys(chat!.people);
    for (const person of people) this.#put(person, by, change, act, seq);
    const { n } = this.account(by);
    if (act.kind === 'add') {
      const now = this.account(by).chats[chatId]!;
      for (const person of act.people) {
        const fresh = { unread: [], pinned: never(false), archived: never(false), mutedUntil: never(0), draft: never('') };
        const readUpTo = { ...now.readUpTo, [person]: now.lastSeq };
        this.#put(person, by, change, { kind: 'joined', chat: { ...now, ...fresh, readUpTo } }, null);
      }
    }
    if (act.kind === 'leave') this.#succeed(by, change, Object.keys(chat!.people).filter((p) => p !== by));
    return { n };
  }

  /** When the last owner leaves, the highest person who stays takes over. */
  #succeed(by: string, change: Change, left: string[]): void {
    const chat = left[0] && this.account(left[0]).chats[change.chatId];
    if (!chat) return;
    const roles = CHATS[chat.kind].roles.map(([role]) => role);
    const highest = left.toSorted((a, b) => roles.indexOf(chat.people[b]!.role) - roles.indexOf(chat.people[a]!.role))[0]!;
    if (chat.people[highest]!.role === roles.at(-1)) return;
    for (const p of left) this.#put(p, by, change, { kind: 'role', person: highest, role: roles.at(-1)!, seen: 0 }, null);
  }

  #put(person: string, by: string, change: Change, act: Update['act'], seq: number | null): void {
    const account = this.account(person);
    const update: Update = { n: ++account.n, chatId: change.chatId, by, at: change.at, acceptedAt: Date.now(), seq, act };
    account.chats = apply(account.chats, update, person);
    const sent = act.kind === 'joined' ? { ...update, act: { ...act, chat: newestOnly(act.chat) } } : update;
    account.log.push(sent);
    for (const link of account.links) if (link.up) link.arriving.push(structuredClone(sent));
  }

  updates(person: string, after: number) {
    const { n, log, chats } = this.account(person);
    if (after === 0 || n - after > this.remembers) {
      return { n, chats: Object.fromEntries(Object.values(chats).map((c) => [c.id, newestOnly(withoutGone(c))])) };
    }
    return { updates: log.filter((u) => u.n > after) };
  }

  page(person: string, chatId: string, place: Place, atMost: number): Page {
    const { n, chats } = this.account(person);
    const chat = withoutGone(chats[chatId]!);
    let from;
    if ('before' in place) from = place.before - atMost;
    else if ('after' in place) from = place.after + 1;
    else {
      const seq = typeof place.around === 'number' ? place.around : (chat.messages[place.around]?.seq ?? 0);
      from = seq - atMost / 2;
    }
    const to = Math.min(chat.lastSeq, from + atMost - 1);
    from = Math.max(1, from);
    return { n, from, to, messages: Object.values(chat.messages).filter((m) => m.seq! >= from && m.seq! <= to) };
  }
}

const withoutGone = (chat: Chat): Chat => {
  const there = (m: { disappearsAt: number | null }) => m.disappearsAt === null || m.disappearsAt > Date.now();
  const messages = Object.fromEntries(Object.entries(chat.messages).filter(([, m]) => there(m)));
  return { ...chat, messages, unread: chat.unread.filter(there) };
};

const newestOnly = (chat: Chat): Chat => ({
  ...chat,
  messages: Object.fromEntries(Object.entries(chat.messages).filter(([, m]) => m.seq === chat.lastSeq)),
  known: chat.lastSeq ? [{ from: chat.lastSeq, to: chat.lastSeq }] : [],
});

/** One device's connection. */
export class Link implements Server {
  up = false;
  /** How many of the next answers get lost on the way back. */
  losesAnswers = 0;
  arriving: Update[] = [];
  /** Holds pages back until it is called. */
  held: (() => void)[] | null = null;
  readonly asked: string[] = [];
  readonly server: FakeServer;
  readonly person: string;

  constructor(server: FakeServer, person: string) {
    this.server = server;
    this.person = person;
    server.account(person).links.push(this);
  }

  async #ask<T>(what: string, answer: () => T): Promise<T> {
    this.asked.push(what);
    if (!this.up) throw new Error('no connection');
    const result = structuredClone(answer());
    await null;
    if (!this.up) throw new Error('no connection');
    if (this.losesAnswers > 0) {
      this.losesAnswers--;
      throw new Error('no answer');
    }
    return result;
  }

  send = (change: Change) => this.#ask(change.act.kind, () => this.server.accept(this.person, structuredClone(change)));
  updates = (after: number) => this.#ask('updates', () => this.server.updates(this.person, after));
  file = (id: string) => this.#ask('file', () => new TextEncoder().encode(id));

  async messages(chatId: string, place: Place, atMost: number): Promise<Page> {
    const page = await this.#ask('messages', () => this.server.page(this.person, chatId, place, atMost));
    if (this.held) await new Promise<void>((go) => this.held!.push(go));
    return page;
  }

  signal(signal: Signal): void {
    this.asked.push(signal.kind);
    for (const [person, { links }] of this.server.accounts) {
      if (person === this.person) continue;
      for (const link of links) if (link.up) link.heard.push(signal);
    }
  }
  readonly heard: Signal[] = [];
}

/** A device in someone's hand. */
export class Phone implements Device {
  saved: Saved | null = null;
  readonly stored = new Map<string, Uint8Array>();
  readonly notifications = new Map<string, { chatId: string; title: string; text: string; loudness: string }>();
  readonly told: string[] = [];
  readonly link: Link;
  app: Messenger;

  constructor(server: FakeServer, person: string) {
    this.link = new Link(server, person);
    this.app = new Messenger(person, this.link, this);
  }

  load = () => structuredClone(this.saved);
  save = (state: Saved) => {
    this.saved = structuredClone(state);
  };
  files = {
    get: async (id: string) => this.stored.get(id)!,
    put: async (id: string, file: Uint8Array) => void this.stored.set(id, file),
    delete: (id: string) => void this.stored.delete(id),
  };
  notify = (id: string, n: { chatId: string; title: string; text: string; loudness: string }) => void this.notifications.set(id, n);
  takeAway = (id: string) => void this.notifications.delete(id);
  tell = (words: string) => void this.told.push(words);

  async connect(): Promise<void> {
    this.link.up = true;
    this.app.connected();
    await this.settle();
  }

  disconnect(): void {
    this.link.up = false;
    this.link.arriving = [];
    this.app.disconnected();
  }

  /** The app is closed and opened again. */
  restart(): void {
    this.disconnect();
    this.app = new Messenger(this.link.person, this.link, this);
  }

  /** Everything on its way arrives, in the order `mix` gives. */
  async settle(mix: (updates: Update[]) => Update[] = (u) => u): Promise<void> {
    for (let i = 0; i < 3; i++) {
      await quiet();
      for (const update of this.link.arriving.length ? mix(this.link.arriving.splice(0)) : []) this.app.receive(update);
      for (const signal of this.link.heard.splice(0)) this.app.receiveSignal(signal);
    }
    await quiet();
  }

  /** What a chat shows: the preview of each message, and `...` for a gap. */
  sees(chatId: string): string[] {
    return this.app.timeline(chatId).map((item) => {
      if (item.kind === 'gap') return '...';
      const { content } = item.message;
      const words = content?.kind === 'text' ? content.words : (content?.kind ?? 'deleted');
      return item.status === 'sent' ? words : `${words} (${item.status})`;
    });
  }

  message(chatId: string, id: string): Message {
    return this.app.chat(chatId)!.messages[id]!;
  }

  say(chatId: string, words: string, more: Partial<{ answers: { id: string; sender: string }; mentions: string[] }> = {}): string {
    return this.app.send(chatId, { content: { kind: 'text', words }, answers: null, mentions: [], ...more });
  }

  do(chatId: string, act: Act): string | null {
    return this.app.do(chatId, act);
  }
}

export async function quiet(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise((done) => setImmediate(done));
}
