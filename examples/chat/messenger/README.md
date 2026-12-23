# `messenger`: the state of a messaging app

What a messenger keeps, shows and changes, on every device and without a
connection. A program says what is special about one app. What every messenger
does is promised [here](#what-every-messenger-does), once.

Definition: [dsl.yaml](dsl.yaml), grammar: [messenger.ohm](messenger.ohm). A
complete program: [porch.delight](../porch.delight).

```delight
use "./messenger"

messenger notes

every room {
  at most 20 people

  members can {
    send a message
    leave
  }
}

message text {
  words are text, at most 500 characters

  preview "{words}"
}

deleted messages {
  leave no mark
}

to send a message {
  works offline, waits up to 1 day
  failed "Not sent"
}

to leave {
  needs a connection "Connect to leave"
  failed "You are still in this room"
}

notify with a sound {
  a message in a room
}
```

A program may be split over files that `import` each other. They share all names.
Whole phrases, such as `newest message first`, are written with one space between
words.

## What every messenger does

A program does not say these things, and an implementor does all of them.

**Changes**

1. A change that works offline shows at once, on top of what the server has sent.
2. Waiting changes are sent when there is a connection: in each chat one at a
   time, in the order they were made. An error in between is tried again after 1
   second, then after twice as long each time, up to 1 minute.
3. A change has an ID and keeps it when it is sent again. The server does one ID
   once and answers the same each time, so nothing happens twice.
4. A change fails when the server refuses it, or when it has waited its time. It
   is undone and the `failed` words show. A message that failed stays in its chat,
   marked as failed. It can be sent again, with its old ID and a new time, or
   forgotten. What was done to it waits with it.
5. Deleting a message that never left the device sends nothing.
6. A change that `needs a connection` is sent once, and shows when the server has
   accepted it. Without a connection its words show instead.

**Two devices, or two people**

7. The server gives every change it accepts to everyone it concerns, numbered 1,
   2, 3 for each person. A device takes them in that order. It ignores one it has
   had, and asks for those that are missing. When too many are missing, the server
   gives all chats anew instead, each with its newest message.
8. `the latest wins` goes by when the change was made, not by when it arrived. A
   time in the future counts as the time of arrival. For equal times, the later
   arrival wins.
9. `the first wins` means that a change names the version it was made on. The
   server refuses it if there is a newer one.
10. Deleting always wins over editing, reacting and voting.
11. Read marks only move forward. They, pins, mutes and archives follow a person to
    every device. They work offline and wait as long as it takes. For all but read
    marks, the latest wins. Of several that wait, only the last is sent.

**Messages**

12. Messages are in the order the server accepted them, numbered 1, 2, 3 in each
    chat. Waiting ones come after them, in the order they were written. A message
    has the time at which the server accepted it.
13. Any message may answer another one and mention people. An answer shows the
    preview of what it answers, if the device holds it.
14. A place in history that the device does not hold is a gap. It can be filled from
    either end, and a jump to an old message loads around it. When a chat opens, the
    page around where it opens is loaded, unless a whole page is there.
15. What changes while a page is on its way is not lost. A page may also be ahead of
    the changes a device has: its messages show at once, and only once.
16. When a message disappears or is deleted, its notifications, its unread mark and
    its picture or sound go with it, on every device.
17. The newest message of a chat stays on the device whatever its age, for the chat
    list. So does everything in a chat that is open.

**Unread and notifications**

18. Unread are the messages of others after the read mark, also those the device
    does not hold. The server says which they are when it gives a chat anew.
19. Nothing notifies about a person's own changes, about a chat that is open, about
    what is already read, or about what no `notify` line can name, such as an edit. A
    reaction or a vote notifies when the device holds the message.
20. A message that fits several lines notifies the loudest way. In a muted chat, only
    what is under `still notify` does, the same way as when not muted.
21. A notification has the name of the chat and the preview of the message. It goes
    away once the message is read on any device or the reaction is taken back. One
    about a reaction or a new chat also goes when the chat is opened.

**People**

22. A role can do what is listed for it and for every role above it in the file.
    Whoever starts a chat has the last role. People who are added get the first.
23. People can only be removed, or given another role, by someone of a higher role,
    and no higher than that person's own.
24. When nobody with the last role is left, the server gives it to the person with
    the highest role, the one who has been there longest.
25. Someone who leaves or is removed loses the chat on every device, with
    everything in it.
26. A device says that its person is typing or online, at most twice in the time
    after which it ends. A message ends typing.

## Declarations

### The chat list

| Line | Meaning |
|---|---|
| `newest message first`, `unread chats first` | The order. With the second, chats with unread messages come first, and each part has the newest first. |
| `pinned chats on top, latest pin first` | Pinned chats come before the others. |
| `at most 5 pins, the oldest makes room` | Pinning a sixth unpins the oldest. |
| `archived chats come back with a new message` | A new message, sent or received, ends the archiving. With `, unless muted`, not in a chat that is muted then. |
| `archived chats stay archived` | It does not. |

### `unread messages`

| Line | Meaning |
|---|---|
| `a chat opens at the first unread message`, `... at the newest message` | Where. With nothing unread, at the newest. |
| `the app icon counts unread messages`, `... unread chats` | The number on the icon. |

### Notifications

`notify with a sound`, `notify silently` and `never notify` hold what does so. Each
of these stands in exactly one of them:

`a message in a <kind of chat>`, once for each kind · `a mention in any chat` · `a
reply to you in any chat` · `a reaction to your message` · `a vote in your poll` ·
`you are added to a chat`, also when someone starts one with you

`muted chats` has these lines:

| Line | Meaning |
|---|---|
| `for 1 hour, 8 hours or until turned back on` | How long people can mute. |
| `still notify about a mention`, `... a reply to you` | What muting does not stop. |
| `the app icon counts nothing else` | From a muted chat, the icon only counts what still notifies. Without it, everything. |

### `unsent drafts`

| Line | Meaning |
|---|---|
| `follow you to every device` | The latest wins. Without it, a draft stays on its device. |
| `preview "Draft: {draft}"` | What the chat list shows in place of the last message. |

Sending a message ends the draft.

### Kinds of chat

`every <name> { ... }`, with one or more words as its name.

| Line | Meaning |
|---|---|
| `2 people`, `at most 500 people` | How many. |
| `shows who is typing`, `... online`, `... has read a message` | What people see of each other. |
| `members can { ... }` | The first role, and what it can do. The name is up to the program. |
| `everyone can { ... }`, `both can { ... }` | The first role of a chat without roles. |
| `admins can also { ... }` | The next role, which can do all of the above too. |

What people can do is one of `send a message`, `edit their own message`, `delete
their own message`, `delete anyone's message`, `react`, `vote`, `leave`, `add
people`, `remove people`, `change the name or picture`, `change disappearing
messages`, `change roles`. `delete anyone's message` includes one's own, without
the time limit. Outside a chat, `everyone can { start a chat }`.

`typing ends 6 seconds after the last key` and `online ends 1 minute after the last
activity` say when these stop showing.

### Kinds of message

`message <name> { ... }`.

| Line | Meaning |
|---|---|
| `words are text, at most 4000 characters` | A part of it. `is` and `are` mean the same. |
| `caption is text, optional, at most 1000 characters` | A part that may be missing. An empty one is missing. One that is not optional cannot be empty. |
| `photo is a picture`, `recording is a sound` | A file. The message has its ID, and the file loads when it is opened. |
| `answers are 2 to 10 choices` | A list of texts, for people to vote on. |
| `each person picks one`, `... any number` | How many. A new pick replaces the old one. |
| `the sender can edit words` | An edit changes this part. A kind without this line cannot be edited. |
| `preview "Photo"` | The short form, with parts in `{ }`. |
| `preview with caption "Photo: {caption}"` | The short form when that optional part is there. |

`deleted messages` either `leave a mark for everyone`, with a `preview`, or `leave no
mark`. `disappearing messages` has the times `a chat can choose`, what holds in a new
chat (`off in a new chat`, or `7 days in a new chat`), and `the time starts at
sending`. A new choice is for messages sent after it.

### What people do

`to <something people can do> { ... }`. Each one that somebody can do has such a
block.

| Line | Meaning |
|---|---|
| `works offline, waits up to 1 day` | It shows at once, and fails when the server has not had it for this long. |
| `needs a connection "Connect to leave"` | It does not, and these words show. |
| `failed "Not sent"` | What people see when it fails. |
| `the latest wins` | When two people or devices change the same thing. |
| `the first wins, others see "..."` | The second one is refused, and these words show in place of the `failed` ones. |
| `only within 2 days of sending` | For editing and deleting one's own message: when the person can do it. It may reach the server later, while it waits. |
| `a new reaction replaces the old one` | For `react`. Without it, a person can have several. |

### What a device keeps

`history loads 50 messages at a time`: the size of a page.

`keep on the device { ... }`:

| Line | Meaning |
|---|---|
| `chats while you are in them` | |
| `messages for 365 days after sending` | |
| `pictures for 30 days after you last open them` | Loading one to show it is opening it. Also `sounds`. |
| `drafts for 90 days after you last change them` | There is no other copy to load, so an old draft is gone. |

Each may say `forever`, except chats. What the device let go of loads again when
someone looks for it.

## AST

Every key is always present. Times are milliseconds. A program over several
files has one block for each, and each has all of these keys, `null` or `[]` where
the file says nothing.

```ts
type Messenger = {
  kind: "messenger";
  chatList: {
    kind: "chatList"; first: "newest" | "unread";
    pins: { kind: "pins"; onTop: boolean; most: number | null };
    archived: "returns" | "returns unless muted" | "stays";
  } | null;
  unread: { kind: "unread"; opensAt: "first unread" | "newest"; icon: "messages" | "chats" } | null;
  notify: { kind: "notify"; how: "sound" | "silent" | "never"; about: Notice[] }[];
  muted: {
    kind: "muted"; timesMs: number[]; untilTurnedOn: boolean;
    still: ("mention" | "reply")[]; iconIgnoresRest: boolean;
  } | null;
  drafts: { kind: "draft"; everyDevice: boolean; preview: Preview } | null;
  everyone: Right[];                               // `start a chat`
  chats: Chat[];
  ends: { kind: "ends"; what: "typing" | "online"; afterMs: number }[];
  messages: Message[];
  deleted: { kind: "deleted"; mark: boolean; preview: Preview | null } | null;
  disappearing: {
    kind: "disappearing"; timesMs: number[];
    newChat: "off" | "on"; newChatMs: number | null; from: "sending";
  } | null;
  changes: Change[];
  history: { kind: "history"; atATime: number } | null;
  keep: { kind: "keep"; kept: Kept[] } | null;
}

type Notice = {
  kind: "notice"; event: "message" | "mention" | "reply" | "reaction" | "vote" | "added";
  chat: string | null;                             // the kind of chat, for a message
}

type Chat = {
  kind: "chat"; name: string; doc: string | null;
  people: { kind: "people"; from: number; to: number };
  shows: { kind: "shows"; what: "typing" | "online" | "read" }[];
  roles: { kind: "role"; name: string; rank: "first" | "also"; can: Right[] }[];   // lowest first
}
type Right = { kind: "right"; name: string }       // as written: "add people"

type Message = {
  kind: "message"; name: string; doc: string | null;
  fields: {
    kind: "field"; name: string; optional: boolean;
    type: "text" | "picture" | "sound" | "choices";
    atMost: number | null;                         // characters of a text
    from: number | null; to: number | null;        // how many choices
  }[];
  edits: { kind: "edit"; field: string }[];
  picks: "one" | "any number" | null;
  preview: Preview;
  previewWith: { kind: "previewWith"; field: string; words: Words }[];
}
type Preview = { kind: "preview"; words: Words }
type Words = (string | { kind: "fieldUse"; name: string })[]

type Change = {
  kind: "change"; name: string; doc: string | null;   // a right, or "start a chat"
  withinMs: number | null; newReplacesOld: boolean;
  offline: { kind: "offline"; waitMs: number } | null; // one of these two is null
  connection: string | null;
  wins: { kind: "wins"; who: "latest" | "first"; othersSee: string | null } | null;
  failed: string;
}

type Kept = {
  kind: "kept"; what: "chat" | "message" | "picture" | "sound" | "draft";
  forMs: number | null;                            // null: forever
  after: "leaving" | "sending" | "opening" | "change" | null;
}
```

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The text does not match the grammar. |
| `needs-offline` | error | A change says neither `works offline` nor `needs a connection`. |
| `offline-or-not` | error | It says both. |
| `needs-failed` | error | A change does not say what people see when it fails. |
| `needs-winner` | error | Two devices can make a change at once, and it does not say who wins. |
| `no-contest` | error | A change says who wins, but two of them never clash. |
| `first-offline` | error | `the first wins` for a change that waits offline, which would nearly always lose. |
| `no-limit`, `no-reaction` | error | A line that only fits editing and deleting one's own, or `react`. |
| `undescribed` | error | Someone can do something that no `to ...` block describes. |
| `nobody-can` | error | A `to ...` block describes something that nobody can do. |
| `nobody-sends` | error | No role of a chat can send a message. |
| `cannot-leave` | error | The first role cannot leave, or someone can leave a chat that always has the same people. |
| `one-role` | error | Someone can change roles where there is only one. |
| `role-order` | error | A chat has no first role (`can`), or two. |
| `already-can` | error | A role is given what a role before it can do. |
| `needs-size` | error | A kind of chat does not say how many people it holds. |
| `needs-preview` | error | A kind of message, a deleted message or a draft has no short form. |
| `maybe-missing` | error | A plain preview uses an optional part. |
| `always-there` | error | `preview with` a part that is never missing. |
| `no-mark`, `needs-mark` | error | A preview for a deleted message that leaves no mark, or no word on the mark. |
| `field-type` | error | A preview or an edit of something that is not text. |
| `needs-limit` | error | A text can be of any length. |
| `needs-picks`, `needs-choices` | error | Choices without `each person picks`, or the other way round. |
| `needs-deleted` | error | A file with kinds of message does not say what deleting leaves. |
| `needs-times` | error | `disappearing messages` lacks one of its three lines. |
| `needs-notify` | error | Nothing says whether something notifies. |
| `two-sounds` | error | Something is said to notify in two ways. |
| `needs-part` | error | A part of the program, or a line of it, is missing. |
| `never-ends` | error | A chat shows typing or online, and nothing says when that ends. |
| `kept-forever` | error | Nothing says how long something stays on the device. |
| `duplicate` | error | A name, a block or a line is there twice, such as two rules for who wins. |
| `unresolved`, `wrong-kind` | error | A name means nothing here, or something else. |
| `unused` | warning | Something is kept or ends, and nothing uses it. |

### What the checks cannot see

- They look at each file and at names in the others. A program that leaves out a
  whole part in every file, such as `keep on the device`, is only told when
  something needs that part.
- They do not compare numbers: waiting for longer than an edit is allowed is fine
  for them.
