import { apply, type Chats } from './apply.ts';
import type { Act, Change, Chat, Message, NewMessage, Page, Place, Server, Signal, Update } from './model.ts';
import { cut, join } from './ranges.ts';
import {
  can,
  CHANGES,
  CHATS,
  draftPreview,
  fileOf,
  FOREVER,
  KEEP,
  type Loudness,
  NOTIFY,
  ONLINE_ENDS,
  PAGE,
  previewOf,
  type Right,
  rightFor,
  TYPING_ENDS,
} from './rules.ts';

interface Pending extends Change {
  right: Right | null;
  status: 'waiting' | 'sending' | 'accepted' | 'failed';
  /** Whether the server may have it already. */
  tried: boolean;
  /** The update it became, once accepted. */
  n: number | null;
}

interface Shown {
  chatId: string;
  messageId: string | null;
  /** Whose reaction it is about. */
  reactionBy: string | null;
}

/** What survives a restart. */
export interface Saved {
  n: number;
  chats: Chats;
  pending: Pending[];
  files: Record<string, { chatId: string; messageId: string; kind: 'picture' | 'sound'; openedAt: number }>;
  shown: Record<string, Shown>;
}

export interface Device {
  load(): Saved | null;
  save(state: Saved): void;
  files: {
    get(id: string): Promise<Uint8Array>;
    put(id: string, file: Uint8Array): Promise<void>;
    delete(id: string): void;
  };
  notify(id: string, notification: { chatId: string; title: string; text: string; loudness: Loudness }): void;
  takeAway(id: string): void;
  /** Something to tell the person, such as "Not sent". */
  tell(words: string): void;
}

export interface Row {
  id: string;
  chat: Chat;
  preview: string;
  unread: number;
  unreadToYou: boolean;
  pinned: boolean;
  muted: boolean;
  typing: string[];
}

export type Item =
  | {
      kind: 'message';
      message: Message;
      status: 'waiting' | 'failed' | 'sent';
      answers: string | null;
      readBy: string[];
    }
  | { kind: 'gap'; after: number; before: number };

const FIRST_WAIT = 1_000;
const LONGEST_WAIT = 60_000;
const LONGEST_TIMER = 3_600_000;

/** The chats of one person on one device, up to date, offline too. */
export class Messenger {
  readonly #me: string;
  readonly #server: Server;
  readonly #device: Device;
  readonly #changed: () => void;
  #state: Saved;
  /** `#state.chats` with everything pending done to it. */
  #view: Chats = {};
  #connected = false;
  #openChat: string | null = null;

  readonly #early = new Map<number, Update>();
  #catchingUp = false;
  readonly #busy = new Set<string>();
  readonly #waits = new Map<string, number>();
  /** Updates that came in while a page was loading, for each such page. */
  readonly #loading = new Set<Update[]>();

  readonly #typing = new Map<string, Map<string, number>>();
  readonly #online = new Map<string, number>();
  readonly #signalled = new Map<string, number>();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(me: string, server: Server, device: Device, changed: () => void = () => {}) {
    this.#me = me;
    this.#server = server;
    this.#device = device;
    this.#changed = changed;
    this.#state = device.load() ?? { n: 0, chats: {}, pending: [], files: {}, shown: {} };
    for (const change of this.#state.pending) if (change.status === 'sending') change.status = 'waiting';
    this.#update();
  }

  // What the app shows.

  chat(id: string): Chat | undefined {
    return this.#view[id];
  }

  chatList(): { chats: Row[]; archived: Row[] } {
    const pinnedAt = (c: Chat) => (c.pinned.value ? c.pinned.at : 0);
    const chats = Object.values(this.#view).sort(
      (a, b) => pinnedAt(b) - pinnedAt(a) || b.newestAt - a.newestAt || a.id.localeCompare(b.id),
    );
    return {
      chats: chats.filter((c) => !c.archived.value).map((c) => this.#row(c)),
      archived: chats.filter((c) => c.archived.value).map((c) => this.#row(c)),
    };
  }

  /** The number on the app's icon. */
  badge(): number {
    const counted = Object.values(this.#view).map((c) => c.unread.filter((u) => u.toYou || !muted(c)).length);
    return counted.reduce((sum, n) => sum + n, 0);
  }

  /** The messages this device holds, in order, with a gap wherever some are missing. */
  timeline(chatId: string): Item[] {
    const chat = this.#view[chatId];
    if (!chat) return [];
    const messages = Object.values(chat.messages);
    const sent = messages.filter((m) => m.seq !== null).sort((a, b) => a.seq! - b.seq!);
    const items: Item[] = [];
    let end = 0;
    for (const { from, to } of [...chat.known, { from: chat.lastSeq + 1, to: chat.lastSeq + 1 }]) {
      if (from > end + 1) items.push({ kind: 'gap', after: end, before: from });
      items.push(...sent.filter((m) => m.seq! >= from && m.seq! <= to).map((m) => this.#item(chat, m)));
      end = to;
    }
    const own = this.#state.pending.flatMap((p) => (p.act.kind === 'send' ? [p.act.message.id] : []));
    const unsent = messages.filter((m) => m.seq === null).sort((a, b) => own.indexOf(a.id) - own.indexOf(b.id));
    return [...items, ...unsent.map((m) => this.#item(chat, m))];
  }

  typing(chatId: string): string[] {
    return active(this.#typing.get(chatId));
  }

  online(person: string): boolean {
    return active(this.#online).includes(person);
  }

  can(chatId: string, act: Act): boolean {
    return can(act, this.#view[chatId], this.#me, Date.now());
  }

  // What the person does.

  /** Does `act`, or gives the words that say why it cannot be done now. */
  do(chatId: string, act: Act): string | null {
    if (!this.can(chatId, act)) throw new Error(`cannot ${act.kind} here`);
    const at = Date.now();
    const right = rightFor(act, this.#view[chatId], this.#me, at);
    const change: Change = { id: crypto.randomUUID(), chatId, at, act };
    if (act.kind === 'delete' && this.#neverLeft(act.messageId)) {
      this.discard(act.messageId);
      return null;
    }
    const { connect } = right ? CHANGES[right] : {};
    if (connect) {
      if (!this.#connected) return connect;
      void this.#doNow(change, right!);
      return null;
    }
    // Only the last of these matters, so an earlier one need not be sent.
    if (right === null) this.#drop((p) => p.chatId === chatId && p.act.kind === act.kind && p.status === 'waiting');
    this.#state.pending.push({ ...change, right, status: 'waiting', tried: false, n: null });
    this.#update();
    void this.#flush(chatId);
    return null;
  }

  send(chatId: string, message: Omit<NewMessage, 'id'>): string {
    const id = crypto.randomUUID();
    this.do(chatId, { kind: 'send', message: { ...message, id } });
    return id;
  }

  /** Sends a failed message again, under its own ID, with what was done to it since. */
  retry(messageId: string): void {
    const own = this.#state.pending.filter((p) => messageOf(p) === messageId);
    for (const change of own) Object.assign(change, { at: Date.now(), status: 'waiting' });
    this.#update();
    if (own[0]) void this.#flush(own[0].chatId);
  }

  /** Forgets a message that failed. */
  discard(messageId: string): void {
    this.#drop((p) => messageOf(p) === messageId);
    this.#update();
  }

  /** Shows a chat. Gives the number of the message to open at: the first unread one, or else the newest. */
  open(chatId: string): number {
    this.#openChat = chatId;
    const chat = this.#view[chatId];
    if (!chat) return 0;
    for (const [id, shown] of Object.entries(this.#state.shown)) {
      if (shown.chatId === chatId && (shown.reactionBy || !shown.messageId)) this.#takeAway(id);
    }
    const first = chat.unread[0]?.seq ?? chat.lastSeq;
    const range = chat.known.find((r) => r.from <= first && r.to >= first);
    const enough = range && (range.from === 1 || range.to - range.from >= PAGE - 1);
    if (first > 0 && !enough && this.#connected) this.load(chatId, { around: first }).catch(() => {});
    return first;
  }

  close(): void {
    this.#openChat = null;
    this.#update();
  }

  /** The message was on screen, and so was everything before it. */
  read(chatId: string, message: Message): void {
    const upTo = message.seq ?? 0;
    if (upTo > (this.#view[chatId]?.readUpTo[this.#me] ?? 0)) this.do(chatId, { kind: 'read', upTo });
  }

  /** Loads a page: around a message, or into a gap from one of its ends. */
  async load(chatId: string, place: Place): Promise<void> {
    const since: Update[] = [];
    this.#loading.add(since);
    let page;
    try {
      page = await this.#server.messages(chatId, place, PAGE);
    } finally {
      this.#loading.delete(since);
    }
    const missed = since.filter((u) => u.n > page.n);
    // All chats were loaded anew meanwhile, and nobody knows what the page missed.
    if (page.n + missed.length < this.#state.n) return this.load(chatId, place);
    this.#merge(chatId, page, missed);
  }

  /** The picture or sound in a message, from the device or else from the server. */
  async file(chatId: string, message: Message): Promise<Uint8Array | null> {
    const file = fileOf(message);
    if (!file) return null;
    const held = this.#state.files[file.id];
    if (held) held.openedAt = Date.now();
    const bytes = held ? await this.#device.files.get(file.id) : await this.#server.file(file.id);
    if (!held && this.#view[chatId]?.messages[message.id]?.content) {
      await this.#device.files.put(file.id, bytes);
      this.#state.files[file.id] = { chatId, messageId: message.id, kind: file.kind, openedAt: Date.now() };
    }
    this.#update();
    return bytes;
  }

  /** A key was pressed in this chat. */
  typed(chatId: string): void {
    const chat = this.#view[chatId];
    if (!chat || !CHATS[chat.kind].shows.typing) return;
    this.#signal(chatId, { kind: 'typing', chatId, person: this.#me }, TYPING_ENDS);
  }

  /** The person did something in the app. */
  active(): void {
    this.#signal('', { kind: 'online', person: this.#me }, ONLINE_ENDS);
  }

  // What the server says.

  connected(): void {
    this.#connected = true;
    this.#waits.clear();
    void this.#catchUp();
    if (this.#openChat) this.open(this.#openChat);
    this.#flushAll();
  }

  disconnected(): void {
    this.#connected = false;
  }

  /** Updates may come in any order, twice, or not at all. */
  receive(update: Update): void {
    if (update.n <= this.#state.n) return;
    this.#early.set(update.n, update);
    this.#take();
    if (this.#early.size) void this.#catchUp();
  }

  receiveSignal(signal: Signal): void {
    if (signal.person === this.#me) return;
    if (signal.kind === 'online') {
      this.#online.set(signal.person, Date.now() + ONLINE_ENDS);
    } else {
      const people = this.#typing.get(signal.chatId) ?? new Map<string, number>();
      this.#typing.set(signal.chatId, people.set(signal.person, Date.now() + TYPING_ENDS));
    }
    this.#update();
  }

  // Keeping up.

  /** Applies the updates that are next, in order. */
  #take(): void {
    const news: Update[] = [];
    for (let next; (next = this.#early.get(this.#state.n + 1)); ) {
      this.#early.delete(next.n);
      this.#state.chats = apply(this.#state.chats, next, this.#me);
      this.#state.n = next.n;
      for (const since of this.#loading) since.push(next);
      if (next.act.kind === 'send') this.#typing.get(next.chatId)?.delete(next.by);
      news.push(next);
    }
    if (!news.length) return;
    this.#update();
    for (const update of news) this.#notify(update);
  }

  async #catchUp(): Promise<void> {
    if (this.#catchingUp || !this.#connected) return;
    this.#catchingUp = true;
    try {
      const missed = await this.#server.updates(this.#state.n);
      if ('updates' in missed) {
        for (const update of missed.updates) if (update.n > this.#state.n) this.#early.set(update.n, update);
      } else if (missed.n > this.#state.n) {
        this.#state = { ...this.#state, n: missed.n, chats: missed.chats };
        for (const n of this.#early.keys()) if (n <= missed.n) this.#early.delete(n);
        this.#update();
      }
      this.#take();
      this.#waits.delete('');
      this.#catchingUp = false;
      if (this.#early.size) void this.#catchUp();
    } catch {
      this.#catchingUp = false;
      this.#later('', () => this.#catchUp());
    }
  }

  /**
   * Adds a page to a chat. What changed since the server read it is done to it
   * here. It may also be ahead of the updates.
   */
  #merge(chatId: string, page: Page, missed: Update[]): void {
    const chat = this.#state.chats[chatId];
    if (!chat) return;
    const fresh = Object.fromEntries(page.messages.map((m) => [m.id, m]));
    const { messages } = missed
      .filter((u) => u.chatId === chatId)
      .reduce((chats, u) => apply(chats, u, this.#me), { [chatId]: { ...chat, messages: fresh } })[chatId]!;
    const loaded = Object.fromEntries(Object.entries(messages).filter(([id]) => id in fresh));
    const known = page.to >= page.from ? join(chat.known, page) : chat.known;
    this.#state.chats = {
      ...this.#state.chats,
      [chatId]: { ...chat, known, lastSeq: Math.max(chat.lastSeq, page.to), messages: { ...chat.messages, ...loaded } },
    };
    this.#update();
  }

  // Sending.

  #flushAll(): void {
    for (const chatId of new Set(this.#state.pending.map((p) => p.chatId))) void this.#flush(chatId);
  }

  /** Sends what waits in a chat, one after the other. */
  async #flush(chatId: string): Promise<void> {
    if (this.#busy.has(chatId)) return;
    this.#busy.add(chatId);
    try {
      for (let change; this.#connected && (change = this.#next(chatId)); ) {
        change.status = 'sending';
        change.tried = true;
        const { id, at, act } = change;
        try {
          const answer = await this.#server.send({ id, chatId, at, act });
          if ('n' in answer) Object.assign(change, { status: 'accepted', n: answer.n });
          else this.#fail(change);
          this.#waits.delete(chatId);
          this.#update();
        } catch {
          change.status = 'waiting';
          this.#later(chatId, () => this.#flush(chatId));
          return;
        }
      }
    } finally {
      this.#busy.delete(chatId);
    }
  }

  /** The next change to send. What was done to a message that failed waits with it. */
  #next(chatId: string): Pending | undefined {
    const failed = this.#failed();
    return this.#state.pending.find((p) => p.chatId === chatId && p.status === 'waiting' && !failed.has(messageOf(p)));
  }

  #failed(): Set<string | null> {
    return new Set(this.#state.pending.filter((p) => p.status === 'failed').map(messageOf));
  }

  /** A message that fails stays, to be sent again. Anything else is undone. */
  #fail(change: Pending): void {
    if (change.act.kind === 'send') change.status = 'failed';
    else this.#drop((p) => p === change);
    if (change.right) this.#device.tell(CHANGES[change.right].failed);
  }

  async #doNow(change: Change, right: Right): Promise<void> {
    const { failed, tooLate } = CHANGES[right];
    try {
      const answer = await this.#server.send(change);
      if ('refused' in answer) this.#device.tell(answer.refused === 'too late' && tooLate ? tooLate : failed);
    } catch {
      this.#device.tell(failed);
    }
  }

  /** Tries again after a second, and then after twice as long each time. */
  #later(what: string, again: () => Promise<void>): void {
    const wait = this.#waits.get(what) ?? FIRST_WAIT;
    this.#waits.set(what, Math.min(wait * 2, LONGEST_WAIT));
    setTimeout(() => {
      if (this.#connected) void again();
    }, wait).unref?.();
  }

  #neverLeft(messageId: string): boolean {
    return this.#state.pending.some(
      (p) => p.act.kind === 'send' && p.act.message.id === messageId && (p.status === 'failed' || !p.tried),
    );
  }

  #drop(which: (change: Pending) => boolean): void {
    this.#state.pending = this.#state.pending.filter((p) => !which(p));
  }

  #signal(key: string, signal: Signal, lasts: number): void {
    const now = Date.now();
    if (!this.#connected || now - (this.#signalled.get(key) ?? 0) < lasts / 2) return;
    this.#signalled.set(key, now);
    this.#server.signal(signal);
  }

  // After every change.

  #update(): void {
    this.#tidy();
    const { chats, pending } = this.#state;
    this.#view = pending.reduce<Chats>((all, { chatId, at, act }) => {
      return apply(all, { n: 0, chatId, by: this.#me, at, acceptedAt: at, seq: null, act }, this.#me);
    }, chats);
    this.#takeAwayOld();
    this.#device.save(this.#state);
    this.#setTimer();
    this.#changed();
  }

  /** Lets go of everything whose time is over. */
  #tidy(): void {
    const now = Date.now();
    const { n } = this.#state;
    this.#drop((p) => (p.n !== null && p.n <= n) || (n > 0 && !this.#state.chats[p.chatId]));
    for (const change of this.#state.pending) if (givesUpAt(change, this.#failed()) <= now) this.#fail(change);

    const kept = Object.values(this.#state.chats).map((chat) => [chat.id, tidied(chat, now, chat.id === this.#openChat)]);
    this.#state.chats = Object.fromEntries(kept);
    for (const [id, file] of Object.entries(this.#state.files)) {
      const message = this.#state.chats[file.chatId]?.messages[file.messageId];
      if (message?.content && file.openedAt + KEEP[file.kind] > now) continue;
      this.#device.files.delete(id);
      delete this.#state.files[id];
    }
  }

  /** Wakes up when the next thing is over. */
  #setTimer(): void {
    const now = Date.now();
    const failed = this.#failed();
    const ends = [
      ...this.#online.values(),
      ...[...this.#typing.values()].flatMap((people) => [...people.values()]),
      ...this.#state.pending.map((p) => givesUpAt(p, failed)),
      ...Object.values(this.#state.chats).flatMap((c) => [
        c.mutedUntil.value,
        ...[...Object.values(c.messages), ...c.unread].map((m) => m.disappearsAt ?? FOREVER),
      ]),
    ];
    const next = ends.filter((at) => at > now).reduce((a, b) => Math.min(a, b), now + LONGEST_TIMER);
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#update(), next - now);
    this.#timer.unref?.();
  }

  // Notifications.

  #notify({ chatId, by, act }: Update): void {
    const chat = this.#view[chatId];
    if (!chat || by === this.#me || chatId === this.#openChat) return;
    const show = (id: string, about: Omit<Shown, 'chatId'>, loudness: Loudness) => {
      const message = about.messageId === null ? null : chat.messages[about.messageId]!;
      this.#state.shown[id] = { chatId, ...about };
      this.#device.notify(id, { chatId, title: chat.look.name, text: message ? previewOf(message) : '', loudness });
      this.#device.save(this.#state);
    };
    if (act.kind === 'send') {
      const unread = chat.unread.find((u) => u.id === act.message.id);
      if (!unread || (muted(chat) && !unread.toYou)) return;
      const loudness = unread.toYou ? NOTIFY.toYou : NOTIFY.message[chat.kind];
      show(unread.id, { messageId: unread.id, reactionBy: null }, loudness);
    } else if (muted(chat)) {
      return;
    } else if (act.kind === 'joined') {
      show(chatId, { messageId: null, reactionBy: null }, NOTIFY.added);
    } else if (act.kind === 'react') {
      const message = chat.messages[act.messageId];
      if (message?.sender !== this.#me || !message.reactions[by]?.value) return;
      show(`${act.messageId} ${by}`, { messageId: act.messageId, reactionBy: by }, NOTIFY.reaction);
    }
  }

  /** Takes away notifications about what was read, deleted, disappeared or taken back. */
  #takeAwayOld(): void {
    for (const [id, { chatId, messageId, reactionBy }] of Object.entries(this.#state.shown)) {
      const chat = this.#view[chatId];
      const message = messageId === null ? undefined : chat?.messages[messageId];
      const current = reactionBy
        ? message?.reactions[reactionBy]?.value
        : chat && (messageId === null || chat.unread.some((u) => u.id === messageId));
      if (!current) this.#takeAway(id);
    }
  }

  #takeAway(id: string): void {
    delete this.#state.shown[id];
    this.#device.takeAway(id);
  }

  // Shaping what is shown.

  #row(chat: Chat): Row {
    const last = this.timeline(chat.id).at(-1);
    return {
      id: chat.id,
      chat,
      preview: chat.draft.value ? draftPreview(chat.draft.value) : last?.kind === 'message' ? previewOf(last.message) : '',
      unread: chat.unread.length,
      unreadToYou: chat.unread.some((u) => u.toYou),
      pinned: chat.pinned.value,
      muted: muted(chat),
      typing: this.typing(chat.id),
    };
  }

  #item(chat: Chat, message: Message): Item {
    const { id, seq, sender, answers } = message;
    const answered = answers && chat.messages[answers.id];
    const readers = Object.entries(chat.readUpTo).filter(([person, upTo]) => person !== sender && seq !== null && upTo >= seq);
    return {
      kind: 'message',
      message,
      status: seq !== null ? 'sent' : this.#failed().has(id) ? 'failed' : 'waiting',
      answers: answered ? previewOf(answered) : null,
      readBy: CHATS[chat.kind].shows.read ? readers.map(([person]) => person) : [],
    };
  }
}

const muted = (chat: Chat) => chat.mutedUntil.value > Date.now();

const active = (until: Map<string, number> = new Map()) =>
  [...until].filter(([, end]) => end > Date.now()).map(([person]) => person);

function messageOf({ act }: Change): string | null {
  if (act.kind === 'send') return act.message.id;
  return 'messageId' in act ? act.messageId : null;
}

function givesUpAt(change: Pending, failed: Set<string | null>): number {
  if (change.status !== 'waiting' || !change.right || failed.has(messageOf(change))) return FOREVER;
  return change.at + CHANGES[change.right].waits!;
}

/**
 * A chat without what disappeared or is too old for this device. Its newest
 * message stays, for the chat list, and so does everything while it is open.
 */
function tidied(chat: Chat, now: number, open: boolean): Chat {
  const there = (m: { disappearsAt: number | null }) => m.disappearsAt === null || m.disappearsAt > now;
  const messages = Object.values(chat.messages);
  const old = open ? [] : messages.filter((m) => m.sentAt + KEEP.messages <= now && m.seq !== chat.lastSeq);
  const draftIsOld = chat.draft.value !== '' && chat.draft.at + KEEP.drafts <= now;
  if (!old.length && !draftIsOld && messages.every(there) && chat.unread.every(there)) return chat;
  return {
    ...chat,
    messages: Object.fromEntries(messages.filter((m) => there(m) && !old.includes(m)).map((m) => [m.id, m])),
    known: cut(chat.known, Math.max(0, ...old.map((m) => m.seq!))),
    unread: chat.unread.filter(there),
    draft: draftIsOld ? { value: '', at: chat.draft.at } : chat.draft,
  };
}
