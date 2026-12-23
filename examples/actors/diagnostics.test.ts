// Every mistake is reported with its code where it was made. A case marks each
// expected code and its column after `#>` on the line it is reported on;
// nothing else may be reported.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const file = join(import.meta.dirname, 'test.delight');

/** Compiles blocks, each one kind of actor or words, and the usual rules. */
function check(source: string, rules = usual): void {
  const expected: string[] = [];
  const text = `use "./actors"\n${source}\nactors usual {\n${rules}\n}\n`
    .split('\n')
    .map((line, i) => {
      const [code, marks = ''] = line.split('#>');
      for (const mark of marks.split(/\s+/).filter(Boolean)) expected.push(`${i + 1}:${mark}`);
      return code!.trimEnd();
    })
    .join('\n');
  const actual = compile(text, { file }).diagnostics.map(
    (d) => `${d.range.start.line}:${d.range.start.column}:${d.severity === 'warning' ? 'warning-' : ''}${d.code}`,
  );
  assert.deepEqual(actual.sort(), expected.sort(), text);
}

const failure = 'if it fails, give up';
const mailbox = 'mailbox { at most 10 messages when full, refuse new ones }';
const sleeps = 'sleeps after 1 minute without a message';
const usual = `${failure}\n${mailbox}\n${sleeps}`;

/** A kind of actor and what it is used with; `lines` start on line 4. */
const door = (lines: string, more = '') => `actors doors {
  one door for each number
${lines}
}
actors words {
  number is text
  outside visitor {
    ring
  }
}
${more}`;

/** A door that is pushed, and then does `lines`, from line 5 on. */
const push = (lines: string, more = '', above = '') =>
  door(
    `on push from the visitor { ${above}
${lines}
  send ring to the visitor
}`,
    more,
  );

test('a program with no mistakes', () => {
  check(
    door(
      `remembers {
  times, at first 0
}
on push from the visitor {
  times goes up by 1
  when times is above 3, send ring to the visitor
}`,
      'actors more { times is a number }',
    ),
  );
});

test('syntax', () => {
  const alone = (line: string) => check(`actors doors {\n  one door for each number\n${line}\n}`);
  alone('on push { shout } #> 17:syntax');
  alone('on push { price = 3 } #> 17:syntax');
  alone('at noon, send ring to the visitor #> 8:syntax');
  alone('on push { is lost } #> 19:syntax');
  // A mailbox always has a limit, and says what happens when it is full.
  alone('mailbox { at most 10 messages } #> 31:syntax');
});

test('a message to a kind that does not understand it', () => {
  check(
    push(
      `  send chime to the bell
  send open to the bell #> 8:not-understood
  send ring to the porch #> 20:unresolved
  send ring to every porch near the door #> 22:unresolved`,
      `actors bells {
  one bell for each number
  on chime { }
}`,
    ),
  );
});

test('a message nobody sends', () => {
  check(
    door(`on push from the visitor { send ring to the visitor }
on pull { } #> 4:never-sent
on slam { #> 4:never-sent
  is never lost or repeated
}`),
  );
});

test('a kind of actor that nothing reaches', () => {
  check(
    push(
      '',
      `actors bells {
  one bell for each number #> 7:never-reached
}
actors yard {
  outside gardener { #> 11:never-reached
  }
}`,
    ),
  );
});

const bell = `actors bells {
  one bell for each number
  on chime from the visitor {
    can answer done
    can answer broken
    when bell is bell, answer broken
    answer done
  }
  on polish from the visitor { }
}`;
const asking = (lines: string) => door(`other messages wait while it asks the bell\non push from the visitor {\n  send ring to the visitor\n${lines}\n}`, bell);

test('asks', () => {
  check(
    asking(`  ask the bell to chime {
    on done, send ring to the visitor
    on broken, send ring to the visitor
    on no answer in 1 second, send ring to the visitor
  }`),
  );
  check(
    asking(`  ask the bell to chime { #> 3:answers
    on done, send ring to the visitor
    on no answer in 1 second, send ring to the visitor
  }
  ask the bell to chime { #> 3:answers
    on done { }
    on broken { }
    on late { }
    on no answer in 1 second { }
  }
  ask the bell to chime { #> 19:no-time-limit
    on done { }
    on broken { }
  }
  ask the bell to polish { #> 19:no-answer
    on no answer in 1 second { }
  }
  send chime to the bell #> 8:must-ask
  ask the visitor to ring { #> 11:undeclared-wait 22:no-answer
    on no answer in 1 second { }
  }`),
  );
  check(
    asking(`  ask the bell to chime {
    on done { }
    on done { } #> 8:duplicate
    on broken { }
    on no answer in 1 second { }
    on no answer in 1 second { } #> 5:duplicate
  }`),
  );
  check(door('other messages wait while it asks the bell #> 39:warning-unused\non push from the visitor { send ring to the visitor }', bell));
});

test('an answer that is never given, or that nobody declared', () => {
  check(
    push(
      `  can answer open
  can answer locked #> 14:never-given
  answer open
  answer maybe #> 10:unresolved`,
    ),
  );
  check(
    push(
      `  is never lost or repeated
  can answer open
  answer open`,
    ).replace('on push from the visitor { ', 'on push from the visitor { #> 4:answered-or-saved'),
  );
});

test('two kinds that could wait for each other', () => {
  const kind = (name: string, other: string) => `actors ${name}s {
  one ${name} for each number
  other messages wait while it asks the ${other} #> 41:waits-in-turn
  on call from the visitor {
    can answer yes
    ask the ${other} to call {
      on yes, answer yes
      on no answer in 1 second { }
    }
  }
}`;
  check(`${push('')}${kind('ann', 'bob')}\n${kind('bob', 'ann')}`);
});

test('failing, a full mailbox and sleep are always decided', () => {
  const source = (marks: string) => push('').replace('each number', `each number ${marks}`);
  check(source(''));
  check(source('#> 3:no-failure-rule'), `${mailbox}\n${sleeps}`);
  check(source('#> 3:no-mailbox'), `${failure}\n${sleeps}`);
  check(source('#> 3:no-sleep'), `${failure}\n${mailbox}`);
  check(source(''), `${usual}\n${failure} #> 1:duplicate`);
  check(`${source('')}\nactors again { ${failure} }`, `${failure} #> 1:duplicate\n${mailbox}\n${sleeps}`);
});

test('what must arrive is never dropped', () => {
  check(
    door(`on push from the visitor {
  is never lost or repeated
  send ring to the visitor
}
mailbox { at most 10 messages when full, drop the oldest } #> 1:can-be-dropped`),
  );
});

test('groups', () => {
  const guards = (group: string, lines: string) =>
    push(
      '  send chime to the bell',
      `actors bells {
  one bell for each number
${group}
  on hang from the visitor, with door, bell { }
  on chime {
${lines}
  }
}`,
    );
  check(guards('can be guarding a door', '    start guarding the door\n    send chime to every bell guarding the door'));
  check(guards('can be guarding a door #> 8:nobody-joins', '    send chime to every bell guarding the door'));
  check(guards('can be guarding a door #> 8:warning-unused', '    start guarding the door\n    stop guarding the door'));
  check(
    guards(
      'can be guarding a door',
      `    start guarding the door
    start guarding the bell #> 5:group
    start near the door #> 11:unresolved
    send chime to every bell guarding the bell #> 19:group
    send chime to every bell near the door #> 30:unresolved`,
    ),
  );
});

test('what an actor knows', () => {
  check(
    door(
      `remembers {
  code
  tries for each visitor, at first 0
  colour #> 3:wrong-kind
  code #> 3:duplicate
}
on push from the visitor, with key {
  when key is code, send ring to the visitor
  when size is above 3, send ring to the visitor #> 8:wrong-kind
  when door is open, send ring to the visitor #> 16:unresolved
  code becomes size #> 16:wrong-kind
  size becomes 3 #> 3:wrong-kind
  shape becomes 3 #> 3:unresolved
  tries becomes 3 #> 3:for-each
  code for the visitor becomes key #> 3:for-each
  remember code #> 12:wrong-kind
  send ring to the last visitor #> 20:wrong-kind
}`,
      `actors more {
  code is text
  key is text
  size is a number #> 3:warning-unused
  tries is a number
  last visitor is a visitor #> 3:warning-unused
  owner is a visitor #> 3:last-word 3:warning-unused
}`,
    ),
  );
});

test('timers', () => {
  check(
    door(
      `remembers {
  closing time
  times
}
on push from the visitor {
  closing time becomes 1 minute from now
  send ring to the visitor
}
at closing time { }
at closing time { } #> 4:duplicate
at times { } #> 4:not-a-time
at opening time { } #> 4:wrong-kind`,
      `actors more {
  closing time is a time
  opening time is a time #> 3:warning-unused
  times is a number
}`,
    ),
  );
});

test('names', () => {
  check(
    door(
      `on push from the visitor, with size, size { #> 38:duplicate
  send ring to the visitor
}
on push from the visitor { } #> 4:duplicate`,
      `actors more {
  size is a number
  size is text #> 3:duplicate 3:warning-unused
  door is text #> 3:duplicate 3:warning-unused
  colour is one of { #> 3:warning-unused
    red #> 5:warning-unused
    red #> 5:duplicate 5:warning-unused
  }
}`,
    ),
  );
});

test('what the checks cannot see', () => {
  // A number compared with a text, a way through a message that never answers,
  // a value the sender does not have, and a bell that only itself rings.
  check(
    push(
      `  can answer open
  when size is code, answer open`,
      `actors bells {
  one bell for each number
  on chime, with size { send chime to the bell }
}
actors more { size is a number code is text }`,
    ).replace('the visitor {', 'the visitor, with size, code {'),
  );
});
