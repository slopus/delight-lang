// Every mistake is reported with its code where it was made. A case marks each
// expected code and its column after `#>` on the line it is reported on;
// nothing else may be reported.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const file = join(import.meta.dirname, 'test.delight');

const undo = 'undo and redo { only if it was not changed or used since or refuse "Changed" }';
const removed = 'an event about something removed { refuse "Removed" }';
const sending = `while an event is being sent {
  show it at once, marked "Sending"
  it counts from when it arrives
  it replaces only the parts it changes
  after 1 day, give up and say "Not saved"
}`;
const usual = `${undo}\n${removed}\n${sending}`;

/** Compiles the lines of one block, from line 3 on, with the rules a program needs once. */
function check(source: string, rules = usual): void {
  const expected: string[] = [];
  const text = `use "./journal"\njournal test {\n${source}\n}\njournal rules {\n${rules}\n}\n`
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

/** A club with members and rounds of drinks, and then `more`. */
const club = (more: string) => `the club {
  name is text, at first "Club"
  open since is a day, at first none
}
event club renamed {
  changes the name of the club
  written as "{name}"
}
event books closed {
  moves open since of the club to a later day, up to today
  or refuse "Later"
  written as "{open since}"
}
a member {
  name is text
  can be marked as away
  while away, owed is always 0
  or refuse "Owes"
}
event member joined {
  adds a member
  written as "{name}"
}
event member went {
  marks a member as away
  written as "{name}"
}
a round {
  price is money
  day is a day
  bought by is a member
  drunk by is at least one member
  fixed when day, old or new, is before open since of the club
  or refuse "Closed"
}
event round added {
  adds a round
  written as "{bought by}"
}
total owed of each member {
  plus the price of every round bought by them
  minus their part of every round
}
rule part of a round {
  gives money for each member
  worked out from price, drunk by
}
${more}`;

test('a program with no mistakes', () => {
  check(club(`event member back {
  unmarks a member as away
  written as "{name}"
}
event round removed {
  removes a round
  written as "{bought by}"
  when saved, tell the buyer
  when undone, tell the buyer again
}
snapshot after books closed
new events are version 2
up to version 1 {
  a round did not say drunk by
  it meant every member not away at the time
  price of a round was called cost
  round added was called drinks added
}`));
});

test('syntax', () => {
  check('a round { price: money } #> 16:syntax');
  check('event x { sets price #> 11:syntax\n}');
  check('total owed { plus price * 2 } #> 19:syntax');
  // There is one `the` thing, so it is neither added nor removed.
  check('event x { adds the club #> 16:syntax\n}');
  // What can be refused says what people then see.
  check('a round { price is money price is always above 0 } #> 50:syntax');
});

test('an event that changes nothing', () => {
  check(club('event member waved { #> 7:changes-nothing\n  written as "{who} waved"\n}'));
});

test('something known that no event changes, and things that never come to be', () => {
  check(`the club {
  name is text, at first "Club" #> 3:never-changed 3:warning-never-used
  motto is text, at first "" #> 3:never-changed 3:warning-never-used
}
a member { #> 3:never-added
  name is text #> 3:warning-never-used
  can be marked as away #> 20:never-changed 20:warning-never-used
}`);
});

test('a rule that no event can break', () => {
  // The books are never closed, so no day is ever locked.
  check(`the club {
  open since is a day, at first none #> 3:never-changed
}
a round {
  day is a day
  fixed when day, old or new, is before open since of the club
  or refuse "Closed"
}
event round added {
  adds a round
  written as "A round"
}`);
  check(club(`a gift {
  giver is a member
  taker is a member
  giver and giver are always different #> 13:always-broken
  or refuse "Two people"
  giver and taker are always different
  or refuse "Two people"
}
event gift added {
  adds a gift
  written as "A gift"
}`));
});

test('a value worked out from itself', () => {
  check(club(`total spent {
  plus their owed of every round #> 14:circular
}
rule half of a round {
  gives money for each member
  worked out from half, price #> 19:circular
}
rule whole of a round {
  gives money for each member
  worked out from owed #> 19:circular
}
rule plan {
  gives a list, each a round without a day
  worked out from owed, plan #> 25:circular
}`));
});

test('an event that breaks undo', () => {
  check(club(`event round removed {
  removes a round
  written as "Gone"
  when saved, tell the buyer #> 3:undo-forgotten
}
event member back {
  unmarks a member as away
  written as "Back"
  cannot be undone "No"
  when undone, tell them #> 3:never-undone
}`));
});

test('two events that claim the same', () => {
  check(club(`event round bought {
  adds a round #> 10:warning-same-claim
  written as "A round"
}
event member left {
  marks a member as away #> 21:warning-same-claim
  written as "Away"
}
event club called {
  changes the name of the club #> 15:warning-same-claim
  written as "Named"
}
event member renamed {
  changes the name of a member
  written as "Named"
}`));
});

test('what a program must decide once', () => {
  check(`the club { #> 1:no-undo-rule 1:no-sending-rule
}`, removed);
  check(club(`event round removed {
  removes a round #> 3:no-removed-rule
  written as "Gone"
}
up to version 1 { #> 1:no-version
  price of a round was called cost
}`), `${undo}\n${sending}`);
  check('', `${usual}\n${undo} #> 1:duplicate`);
});

test('marks, days and numbers', () => {
  check(club(`event round marked {
  marks a round as day #> 20:not-a-mark
  written as "x"
}
event round moved {
  moves price of a round to a later day, up to today #> 9:not-a-day
  or refuse "x"
  written as "x"
}
event member set {
  changes the away of a member #> 15:a-mark
  written as "x"
}
total days {
  plus the day of every round #> 12:not-a-number
}
total bill of each member {
  plus the price of every round price them #> 33:not-one
}
a tip {
  size is text
  giver is a member
  size is always above 0 #> 3:not-a-number
  or refuse "x"
  while giver, days is always 0 #> 9:not-a-mark 16:not-a-balance
  or refuse "x"
}
event tip added {
  adds a tip
  written as "{colour}" #> 16:unresolved
}`));
});

test('`the` and `a`', () => {
  check(club(`event club painted {
  moves open since of a club to a later day, up to today #> 23:one-or-many 9:warning-same-claim
  or refuse "x"
  written as "x"
}
a visit {
  place is a club #> 14:only-one
}
event visit added {
  adds a visit
  written as "{place}"
}`));
});

test('old names', () => {
  check(club(`new events are version 3
up to version 1 {
  round added was called member joined #> 26:duplicate
  colour of a round was called tint #> 3:unresolved
}
up to version 1 { #> 15:duplicate
  a round did not say day
  it meant every member not name at the time #> 29:not-a-mark
}
snapshot after round lost #> 16:unresolved`));
});

test('names that are not declared, or twice', () => {
  check(club(`a member { #> 3:duplicate 3:never-added
  name is text #> 3:warning-never-used
  name is a day #> 3:duplicate 3:warning-never-used
}
event round added { #> 7:duplicate
  removes a glass #> 13:unresolved
  written as "x"
}
total owed { #> 7:duplicate
  plus the price of every glass #> 27:unresolved
}
rule share of a round {
  gives money for each member
  worked out from price
}
total mine of each member {
  minus their share of every member #> 3:not-its-rule
}`));
});
