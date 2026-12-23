import type { Act, Chat, ChatKind, Content, Message, Role } from './model.ts';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const MOST_PINS = 5;
export const PAGE = 50;
export const FOREVER = Number.MAX_SAFE_INTEGER;
export const MUTE_TIMES = [HOUR, 8 * HOUR, 7 * DAY, FOREVER];
export const DISAPPEAR_TIMES = [DAY, 7 * DAY, 90 * DAY];
export const TYPING_ENDS = 6 * SECOND;
export const ONLINE_ENDS = MINUTE;
export const KEEP = { messages: 365 * DAY, picture: 30 * DAY, sound: 7 * DAY, drafts: 90 * DAY };

export type Right =
  | 'send'
  | 'edit'
  | 'deleteOwn'
  | 'deleteAny'
  | 'react'
  | 'vote'
  | 'start'
  | 'add'
  | 'remove'
  | 'leave'
  | 'look'
  | 'role'
  | 'disappear';

interface ChatRules {
  most: number;
  shows: { typing: boolean; online: boolean; read: boolean };
  /** From the lowest to the highest; each can do what those before it can. */
  roles: [Role, Right[]][];
}

export const CHATS: Record<ChatKind, ChatRules> = {
  direct: {
    most: 2,
    shows: { typing: true, online: true, read: true },
    roles: [['everyone', ['send', 'edit', 'deleteOwn', 'react', 'vote', 'disappear']]],
  },
  group: {
    most: 500,
    shows: { typing: true, online: false, read: true },
    roles: [
      ['member', ['send', 'edit', 'deleteOwn', 'react', 'vote', 'leave']],
      ['admin', ['deleteAny', 'add', 'remove', 'look', 'disappear']],
      ['owner', ['role']],
    ],
  },
  channel: {
    most: 5_000,
    shows: { typing: false, online: false, read: false },
    roles: [
      ['follower', ['react', 'vote', 'leave']],
      ['author', ['send', 'edit', 'deleteOwn']],
      ['owner', ['deleteAny', 'add', 'remove', 'look', 'disappear', 'role']],
    ],
  },
};

/** How a change behaves offline (`waits`, or the words that ask to connect) and when it fails. */
interface ChangeRules {
  waits?: number;
  connect?: string;
  within?: number;
  tooLate?: string;
  failed: string;
}

export const CHANGES: Record<Right, ChangeRules> = {
  send: { waits: DAY, failed: 'Not sent' },
  edit: { within: 2 * DAY, waits: 2 * DAY, failed: 'Your edit was not saved' },
  deleteOwn: { within: 2 * DAY, waits: 2 * DAY, failed: 'The message was not deleted' },
  deleteAny: { connect: 'Connect to delete this message', failed: 'The message was not deleted' },
  react: { waits: 7 * DAY, failed: 'Your reaction was not added' },
  vote: { waits: 7 * DAY, failed: 'Your vote was not counted' },
  start: { connect: 'Connect to start a chat', failed: 'The chat was not started' },
  add: { connect: 'Connect to add people', failed: 'Nobody was added' },
  remove: { connect: 'Connect to remove people', failed: 'Nobody was removed' },
  leave: { connect: 'Connect to leave', failed: 'You are still in this chat' },
  look: {
    connect: 'Connect to change this chat',
    tooLate: 'Someone just changed this chat',
    failed: 'The chat was not changed',
  },
  disappear: { connect: 'Connect to change this', failed: 'Disappearing messages were not changed' },
  role: {
    connect: 'Connect to change roles',
    tooLate: 'Someone just changed this role',
    failed: 'The role was not changed',
  },
};

export type Loudness = 'never' | 'silent' | 'sound';

export const NOTIFY = {
  message: { direct: 'sound', group: 'sound', channel: 'silent' } satisfies Record<ChatKind, Loudness>,
  toYou: 'sound',
  reaction: 'silent',
  added: 'silent',
} as const;

const rank = (kind: ChatKind, role: Role) => CHATS[kind].roles.findIndex(([name]) => name === role);

/** The right that `act` takes, or null when it only concerns the person doing it. */
export function rightFor(act: Act, chat: Chat | undefined, me: string, now: number): Right | null {
  switch (act.kind) {
    case 'read':
    case 'draft':
    case 'pin':
    case 'archive':
    case 'mute':
      return null;
    case 'delete': {
      const message = chat?.messages[act.messageId];
      const own = message?.sender === me && now - message.sentAt <= CHANGES.deleteOwn.within!;
      return own && has(chat!, me, 'deleteOwn') ? 'deleteOwn' : 'deleteAny';
    }
    default:
      return act.kind;
  }
}

export function has(chat: Chat, person: string, right: Right): boolean {
  const role = chat.people[person]?.role;
  if (!role) return false;
  return CHATS[chat.kind].roles.slice(0, rank(chat.kind, role) + 1).some(([, rights]) => rights.includes(right));
}

export function can(act: Act, chat: Chat | undefined, me: string, now: number): boolean {
  if (act.kind === 'start') {
    const { most, roles } = CHATS[act.chat];
    const size = act.people.length + 1;
    return size <= most && (roles.length > 1 || size === most);
  }
  if (!chat) return false;
  const right = rightFor(act, chat, me, now);
  if (right && !has(chat, me, right)) return false;
  const above = (person: string) =>
    rank(chat.kind, chat.people[me]!.role) > rank(chat.kind, chat.people[person]?.role ?? 'everyone');
  const message = 'messageId' in act ? chat.messages[act.messageId] : undefined;
  if ('messageId' in act && !message?.content) return false;
  switch (act.kind) {
    case 'send':
      return fits(act.message.content);
    case 'edit': {
      const edited = editContent(message!.content!, act.words);
      const inTime = now - message!.sentAt <= CHANGES.edit.within!;
      return message!.sender === me && inTime && edited !== null && fits(edited);
    }
    case 'vote': {
      const poll = message!.content!;
      return poll.kind === 'poll' && (act.answer === null || act.answer in poll.answers);
    }
    case 'add':
      return Object.keys(chat.people).length + act.people.length <= CHATS[chat.kind].most;
    case 'remove':
      return act.people.every(above);
    case 'role': {
      const next = rank(chat.kind, act.role);
      return above(act.person) && next >= 0 && next <= rank(chat.kind, chat.people[me]!.role);
    }
    case 'disappear':
      return act.after === null || DISAPPEAR_TIMES.includes(act.after);
    case 'mute':
      return act.for === 0 || MUTE_TIMES.includes(act.for);
    default:
      return true;
  }
}

const between = (text: string, least: number, most: number) => text.length >= least && text.length <= most;

function fits(content: Content): boolean {
  switch (content.kind) {
    case 'text':
      return between(content.words, 1, 4_000);
    case 'photo':
      return content.caption === null || between(content.caption, 1, 1_000);
    case 'voice':
      return true;
    case 'poll':
      return between(content.question, 1, 300) && content.answers.length >= 2 && content.answers.length <= 10;
  }
}

/** `content` with new words, or null when its kind cannot be edited. */
export function editContent(content: Content, words: string): Content | null {
  switch (content.kind) {
    case 'text':
      return { ...content, words };
    case 'photo':
      return { ...content, caption: words || null };
    default:
      return null;
  }
}

export function previewOf({ content }: Pick<Message, 'content'>): string {
  switch (content?.kind) {
    case undefined:
      return 'This message was deleted';
    case 'text':
      return content.words;
    case 'photo':
      return content.caption === null ? 'Photo' : `Photo: ${content.caption}`;
    case 'voice':
      return 'Voice message';
    case 'poll':
      return `Poll: ${content.question}`;
  }
}

export const draftPreview = (draft: string) => `Draft: ${draft}`;

/** The picture or sound in a message. */
export function fileOf({ content }: Message): { id: string; kind: 'picture' | 'sound' } | null {
  if (content?.kind === 'photo') return { id: content.photo, kind: 'picture' };
  if (content?.kind === 'voice') return { id: content.recording, kind: 'sound' };
  return null;
}
