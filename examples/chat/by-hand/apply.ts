import type { Chat, Message, NewMessage, Stamped, Update } from './model.ts';
import { join } from './ranges.ts';
import { CHATS, editContent, FOREVER, MOST_PINS } from './rules.ts';

export type Chats = Record<string, Chat>;

const latest = <T>(held: Stamped<T> | undefined, next: Stamped<T>) => (held && held.at > next.at ? held : next);

/**
 * The chats after `update`. It is the only place where chats change: for what
 * the server sends, and for what this device shows before the server has it.
 */
export function apply(chats: Chats, update: Update, me: string): Chats {
  const { act, chatId } = update;
  if (act.kind === 'joined') return { ...chats, [chatId]: act.chat };
  const chat = chats[chatId];
  if (!chat) return chats;
  const next = change(chat, update, me);
  if (next.people[me]) {
    const all = { ...chats, [chatId]: next };
    return act.kind === 'pin' ? makeRoom(all, update.at) : all;
  }
  const { [chatId]: _, ...rest } = chats;
  return rest;
}

function makeRoom(chats: Chats, at: number): Chats {
  const pinned = Object.values(chats).filter((c) => c.pinned.value);
  const over = pinned.sort((a, b) => b.pinned.at - a.pinned.at).slice(MOST_PINS);
  return { ...chats, ...Object.fromEntries(over.map((c) => [c.id, { ...c, pinned: { value: false, at } }])) };
}

function change(chat: Chat, update: Update, me: string): Chat {
  const { act, by, at, n } = update;
  /** Changes a message, if it is held and not deleted. */
  const message = (id: string, to: (held: Message) => Partial<Message>): Chat => {
    const held = chat.messages[id];
    if (!held?.content) return chat;
    return { ...chat, messages: { ...chat.messages, [id]: { ...held, ...to(held) } } };
  };

  switch (act.kind) {
    case 'send':
      return receive(chat, act.message, update, me);
    case 'edit':
      return message(act.messageId, (m) =>
        (m.editedAt ?? 0) > at ? {} : { content: editContent(m.content!, act.words), editedAt: at },
      );
    case 'delete':
      return {
        ...message(act.messageId, () => ({ content: null, reactions: {}, votes: {} })),
        unread: chat.unread.filter((u) => u.id !== act.messageId),
      };
    case 'react':
      return message(act.messageId, ({ reactions }) => ({
        reactions: { ...reactions, [by]: latest(reactions[by], { value: act.emoji, at }) },
      }));
    case 'vote':
      return message(act.messageId, ({ votes }) => ({
        votes: { ...votes, [by]: latest(votes[by], { value: act.answer, at }) },
      }));
    case 'add': {
      const role = CHATS[chat.kind].roles[0]![0];
      const added = act.people.map((person) => [person, { role, version: n }]);
      return { ...chat, people: { ...Object.fromEntries(added), ...chat.people } };
    }
    case 'remove':
      return without(chat, act.people);
    case 'leave':
      return without(chat, [by]);
    case 'look':
      return { ...chat, look: { ...act.look, version: n } };
    case 'role':
      if (!chat.people[act.person]) return chat;
      return { ...chat, people: { ...chat.people, [act.person]: { role: act.role, version: n } } };
    case 'disappear':
      return { ...chat, disappearAfter: latest(chat.disappearAfter, { value: act.after, at }) };
    case 'read':
      return {
        ...chat,
        readUpTo: { ...chat.readUpTo, [by]: Math.max(chat.readUpTo[by] ?? 0, act.upTo) },
        unread: by === me ? chat.unread.filter((u) => u.seq > act.upTo) : chat.unread,
      };
    case 'draft':
      return { ...chat, draft: latest(chat.draft, { value: act.words, at }) };
    case 'pin':
      return { ...chat, pinned: latest(chat.pinned, { value: act.on, at }) };
    case 'archive':
      return { ...chat, archived: latest(chat.archived, { value: act.on, at }) };
    case 'mute':
      return {
        ...chat,
        mutedUntil: latest(chat.mutedUntil, { value: act.for === FOREVER ? FOREVER : at + act.for, at }),
      };
    case 'start':
    case 'joined':
      return chat;
  }
}

function without(chat: Chat, gone: string[]): Chat {
  const people = Object.entries(chat.people).filter(([person]) => !gone.includes(person));
  return { ...chat, people: Object.fromEntries(people) };
}

function receive(chat: Chat, sent: NewMessage, update: Update, me: string): Chat {
  const { by, seq, at, acceptedAt } = update;
  const after = chat.disappearAfter.value;
  const disappearsAt = after === null ? null : acceptedAt + after;
  const message: Message = {
    ...sent,
    sender: by,
    seq,
    sentAt: acceptedAt,
    editedAt: null,
    disappearsAt,
    reactions: {},
    votes: {},
  };
  const back = chat.mutedUntil.value <= acceptedAt && acceptedAt >= chat.archived.at;
  const next: Chat = {
    ...chat,
    newestAt: Math.max(chat.newestAt, acceptedAt),
    archived: back ? { value: false, at: acceptedAt } : chat.archived,
    draft: by === me ? latest(chat.draft, { value: '', at }) : chat.draft,
    messages: chat.messages[sent.id] ? chat.messages : { ...chat.messages, [sent.id]: message },
  };
  if (seq === null) return next;
  const toYou = sent.mentions.includes(me) || sent.answers?.sender === me;
  return {
    ...next,
    lastSeq: Math.max(chat.lastSeq, seq),
    known: join(chat.known, { from: seq, to: seq }),
    unread: by === me ? chat.unread : [...chat.unread, { id: sent.id, seq, toYou, disappearsAt }],
  };
}
