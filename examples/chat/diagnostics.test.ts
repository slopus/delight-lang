// Every mistake is reported with its code where it was made. A case marks each
// expected code and its column after `#>` on the line it is reported on;
// nothing else may be reported.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const file = join(import.meta.dirname, 'test.delight');

function check(body: string, imported?: string): void {
  const expected: string[] = [];
  const source = `use "./messenger"${imported === undefined ? '' : ' import "other.delight"'}\nmessenger m\n${body}\n`
    .split('\n')
    .map((line, i) => {
      const [code, marks = ''] = line.split('#>');
      for (const mark of marks.split(/\s+/).filter(Boolean)) expected.push(`${i + 1}:${mark}`);
      return code!.trimEnd();
    })
    .join('\n');
  const read = () => `use "./messenger" import "test.delight"\nmessenger other\n${imported}\n`;
  const actual = compile(source, { file, read }).diagnostics.map(
    (d) => `${d.range.start.line}:${d.range.start.column}:${d.severity === 'warning' ? 'warning-' : ''}${d.code}`,
  );
  assert.deepEqual(actual.sort(), expected.sort(), source);
}

/** What the cases below stand on: a room where people send and leave. */
const send = `
to send a message {
  works offline, waits up to 1 day
  failed "Not sent"
}`;
const leave = `
to leave {
  needs a connection "Connect to leave"
  failed "You are still here"
}`;
const rings = `
notify with a sound {
  a message in a room
}`;
const room = `
every room {
  at most 9 people
  members can {
    send a message
    leave
  }
}${rings}`;
const base = send + leave + room;
const deleted = `
deleted messages {
  leave no mark
}`;

test('a messenger with no mistakes', () => {
  check(base);
  check(`${base}${deleted}
message note {
  title is text, at most 80 characters
  picture is a picture, optional
  words are text, optional, at most 80 characters
  the sender can edit words
  preview "{title}"
  preview with words "{title}: {words}"
}
history loads 20 messages at a time
keep on the device {
  chats while you are in them
  messages forever
  pictures for 1 day after you last open them
  drafts forever
}`);
});

test('syntax', () => {
  check(`${base}\nto send a massage { #> 4:syntax\n}`);
  check(`${base}\nkeep on the device {\n  messages\n} #> 1:syntax`);
  // Working offline needs an end, too.
  check('to vote {\n  works offline\n} #> 1:syntax');
  check('to vote {\n  works  offline, waits up to 1 day #> 3:syntax\n}');
});

test('a change says what happens offline, and when it fails', () => {
  check(`${leave}${room}
to send a message { #> 4:needs-offline 4:needs-failed
}`);
  check(`${send}${room}
to leave {
  works offline, waits up to 1 day
  needs a connection "Connect" #> 22:offline-or-not
  failed "You are still here"
}`);
});

const roomWith = (right: string) => `${send}${leave}${rings}
every room {
  at most 9 people
  members can {
    send a message
    leave
    ${right}
  }
}`;

test('two changes at once have one winner', () => {
  check(`${roomWith('react')}
to react { #> 4:needs-winner
  works offline, waits up to 1 day
  failed "No"
}`);
  check(`${roomWith('react')}
to react {
  works offline, waits up to 1 day
  the latest wins
  the first wins, others see "Too late" #> 3:duplicate
  failed "No"
}`);
  check(`${roomWith('react')}
to react {
  works offline, waits up to 1 day
  the first wins, others see "Too late" #> 3:first-offline
  failed "No"
}`);
  check(`${roomWith('add people')}
to add people {
  needs a connection "Connect"
  the latest wins #> 3:no-contest
  failed "No"
}`);
});

test('lines that fit only some changes', () => {
  check(`${roomWith('vote')}
to vote {
  a new reaction replaces the old one #> 3:no-reaction
  only within 2 days of sending #> 15:no-limit
  works offline, waits up to 1 day
  the latest wins
  failed "No"
}`);
});

test('rights nobody describes, and rights nobody has', () => {
  check(`${roomWith('vote #> 5:undescribed')}`);
  check(`${base}
to add people { #> 4:nobody-can
  needs a connection "Connect"
  failed "No"
}`);
  check(`${base}
everyone can { start a chat } #> 16:undescribed`);
});

test('who can do what in a chat', () => {
  check(`${send}${leave}${rings}
every room { #> 7:needs-size 7:nobody-sends
  guests can {
  }
  members can also {
    leave
  }
  hosts can { #> 3:role-order
    leave #> 5:already-can
  }
  hosts can also { #> 3:duplicate
  }
}
every pair { #> 7:cannot-leave 7:needs-notify
  2 people
  both can {
    send a message
    leave
  }
}
every hall { #> 7:role-order 7:cannot-leave 7:needs-notify
  at most 9 people
  hosts can also {
    send a message
  }
}
every hall { #> 7:duplicate 7:needs-notify
  at most 9 people
  members can {
    send a message
    leave
  }
}`);
  check(`${roomWith('change roles').replace('every room {', 'every room { #> 7:one-role')}
to change roles {
  needs a connection "Connect"
  the latest wins
  failed "No"
}`);
});

test('every message has a short form', () => {
  check(`${base}${deleted}
message note { #> 9:needs-preview
  words are text, at most 80 characters
}`);
  check(`${base}
message note { #> 1:needs-deleted
  words are text, at most 80 characters
  preview "Note"
}`);
  check(`${base}
deleted messages { #> 1:needs-preview
  leave a mark for everyone
}`);
  check(`${base}
deleted messages {
  leave no mark
  preview "Gone" #> 3:no-mark
}`);
  check(`${base}
deleted messages { #> 1:needs-mark
}`);
});

test('a preview uses what is there', () => {
  check(`${base}${deleted}
message note {
  title is text, at most 80 characters
  words are text, optional, at most 80 characters
  picks are 2 to 4 choices
  each person picks any number
  the sender can edit picks #> 23:field-type
  the sender can edit colour #> 23:unresolved
  preview "{words} {picks} {colour}" #> 13:maybe-missing 21:field-type 29:unresolved
  preview with title "{title}" #> 16:always-there
  preview with words "{picks}" #> 24:field-type
}`);
});

test('limits and choices', () => {
  check(`${base}${deleted}
message note { #> 9:needs-picks
  words are text #> 3:needs-limit
  picks are 2 to 4 choices
  preview "Note"
}
message pick {
  each person picks one #> 3:needs-choices
  preview "Pick"
}`);
});

test('disappearing messages', () => {
  check(`${base}
disappearing messages { #> 1:needs-times
  a chat can choose 1 day or 7 days
  off in a new chat
}`);
});

test('what notifies does so in one way', () => {
  check(`${base}
notify silently {
  a mention in any chat
  a message in a room #> 18:two-sounds
  a message in a hall #> 18:unresolved
}
never notify {
  a mention in any chat #> 3:two-sounds
}`);
  check(`${send}${leave}${room.replace(rings, '').replace('every room {', 'every room { #> 7:needs-notify')}`);
});

const list = `
the chat list {
  newest message first
  archived chats stay archived
}`;
const rest = `
unread messages {
  a chat opens at the newest message
  the app icon counts unread chats
}
muted chats {
  for 1 hour
}
unsent drafts {
  preview "{draft}"
}
history loads 20 messages at a time
keep on the device {
  chats while you are in them
  messages forever
  drafts forever
}
notify silently {
  a mention in any chat
  a reply to you in any chat
  a reaction to your message
  a vote in your poll
  you are added to a chat
}`;

test('the chat list and what goes with it', () => {
  check(base + list + rest);
  check(`${base}${list.replace('the chat list {', 'the chat list { #> 1:needs-part 1:needs-notify')}`);
  check(`${base}${rest}
the chat list { #> 1:needs-part 1:needs-part
  pinned chats on top, latest pin first
}`);
  check(`${base}
unread messages { #> 1:needs-part
  the app icon counts unread chats
}
muted chats { #> 1:needs-part
  still notify about a mention
  still notify about a mention #> 22:duplicate
}`);
  check(`${base}${list}${rest.replace('  preview "{draft}"', '  preview "{words}" #> 13:unresolved')}`);
  check(`${base}${list}${rest.replace('  preview "{draft}"\n', '').replace('unsent drafts {', 'unsent drafts { #> 1:needs-preview')}`);
});

test('nothing is there forever by accident', () => {
  check(`${base}${deleted}
unsent drafts { #> 1:kept-forever
  preview "{draft}"
}
message song {
  tune is a sound #> 3:kept-forever
  preview "Song"
}`);
  check(`${base}
history loads 20 messages at a time
keep on the device { #> 1:kept-forever
  sounds forever #> 3:warning-unused
  messages forever
}`);
  check(`${base}
keep on the device { #> 1:needs-part
  chats while you are in them
  messages forever
  messages forever #> 3:duplicate
  drafts forever
}`);
  check(`${send}${leave}${rings}
every room {
  at most 9 people
  shows who is typing #> 3:never-ends
  members can {
    send a message
    leave
  }
}
online ends 1 minute after the last activity #> 1:warning-unused`);
});

test('a messenger over several files', () => {
  check(send + leave, room);
  check(send + rings, leave + room.replace(rings, ''));
});
