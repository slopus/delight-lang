import type { Range } from './ranges.ts';

export type ChatKind = 'direct' | 'group' | 'channel';
export type Role = 'everyone' | 'member' | 'follower' | 'author' | 'admin' | 'owner';

/** Pictures and sounds are kept apart from messages, under the ID that stands here. */
export type Content =
  | { kind: 'text'; words: string }
  | { kind: 'photo'; photo: string; caption: string | null }
  | { kind: 'voice'; recording: string }
  | { kind: 'poll'; question: string; answers: string[] };

/** A value where the latest change wins, whatever the order of arrival. */
export interface Stamped<T> {
  value: T;
  at: number;
}

export interface NewMessage {
  id: string;
  content: Content;
  answers: { id: string; sender: string } | null;
  mentions: string[];
}

export interface Message extends Omit<NewMessage, 'content'> {
  /** Null once it is deleted. */
  content: Content | null;
  sender: string;
  /** Its number in the chat, without holes; null while the server does not have it. */
  seq: number | null;
  sentAt: number;
  editedAt: number | null;
  disappearsAt: number | null;
  reactions: Record<string, Stamped<string | null>>;
  votes: Record<string, Stamped<number | null>>;
}

export interface Unread {
  id: string;
  seq: number;
  /** It mentions you or answers you. */
  toYou: boolean;
  disappearsAt: number | null;
}

export interface Chat {
  id: string;
  kind: ChatKind;
  look: Look & { version: number };
  people: Record<string, { role: Role; version: number }>;
  disappearAfter: Stamped<number | null>;
  newestAt: number;
  lastSeq: number;
  /** All unread messages, also those this device does not hold. */
  unread: Unread[];
  readUpTo: Record<string, number>;
  pinned: Stamped<boolean>;
  archived: Stamped<boolean>;
  mutedUntil: Stamped<number>;
  draft: Stamped<string>;
  /** Some of its messages, and which stretches of the chat they cover. */
  messages: Record<string, Message>;
  known: Range[];
}

export interface Look {
  name: string;
  picture: string | null;
}

export type Act =
  | { kind: 'send'; message: NewMessage }
  | { kind: 'edit'; messageId: string; words: string }
  | { kind: 'delete'; messageId: string }
  | { kind: 'react'; messageId: string; emoji: string | null }
  | { kind: 'vote'; messageId: string; answer: number | null }
  | { kind: 'start'; chat: ChatKind; look: Look; people: string[] }
  | { kind: 'add' | 'remove'; people: string[] }
  | { kind: 'leave' }
  | { kind: 'look'; look: Look; seen: number }
  | { kind: 'role'; person: string; role: Role; seen: number }
  | { kind: 'disappear'; after: number | null }
  | { kind: 'read'; upTo: number }
  | { kind: 'draft'; words: string }
  | { kind: 'pin' | 'archive'; on: boolean }
  | { kind: 'mute'; for: number };

/** Something a person did. The server does one ID once, however often it is sent. */
export interface Change {
  id: string;
  chatId: string;
  at: number;
  act: Act;
}

/** A change the server accepted, or a chat this person now is in. */
export interface Update {
  /** Its place among everything one person gets: 1, 2, 3 and so on. */
  n: number;
  chatId: string;
  by: string;
  at: number;
  acceptedAt: number;
  seq: number | null;
  act: Act | { kind: 'joined'; chat: Chat };
}

export interface Page extends Range {
  /** The last update it includes. */
  n: number;
  messages: Message[];
}

export type Place = { around: string | number } | { before: number } | { after: number };
export type Signal = { kind: 'typing'; chatId: string; person: string } | { kind: 'online'; person: string };

/** Every request rejects when there is no connection. */
export interface Server {
  send(change: Change): Promise<{ n: number } | { refused: 'too late' | 'not allowed' }>;
  updates(after: number): Promise<{ updates: Update[] } | { n: number; chats: Record<string, Chat> }>;
  messages(chatId: string, place: Place, atMost: number): Promise<Page>;
  file(id: string): Promise<Uint8Array>;
  signal(signal: Signal): void;
}
