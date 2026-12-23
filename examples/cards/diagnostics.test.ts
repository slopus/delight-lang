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
  const source = `use "./deckbuilder"${imported === undefined ? '' : ' import "other.delight"'}\ndeckbuilder d\n${body}\n`
    .split('\n')
    .map((line, i) => {
      const [code, marks = ''] = line.split('#>');
      for (const mark of marks.split(/\s+/).filter(Boolean)) expected.push(`${i + 1}:${mark}`);
      return code!.trimEnd();
    })
    .join('\n');
  const read = () => `use "./deckbuilder" import "test.delight"\ndeckbuilder other\n${imported}\n`;
  const actual = compile(source, { file, read }).diagnostics.map(
    (d) => `${d.range.start.line}:${d.range.start.column}:${d.severity === 'warning' ? 'warning-' : ''}${d.code}`,
  );
  assert.deepEqual(actual.sort(), expected.sort(), source);
}

/** What the cases below stand on: one hero with one card, and one way to get more. */
const base = `
hero Ada {
  has 9 health
  starts with 5 Poke
}
starting attack Poke {
  costs 1 energy
  deal 1 damage, 2 when upgraded
}
each card to choose from is {
  otherwise common
}
common skill Duck {
  costs 1 energy
  gain 2 guard, 3 when upgraded
}`;
const sore = `
bad status Sore {
  hits deal 50 percent more damage to it
}`;
/** A common card with these lines. */
const card = (lines: string, type = 'attack') => `${base}
common ${type} Test {
  costs 1 energy, 0 when upgraded
  ${lines}
}`;
const met = `
the road {
  a last fight
}
last fights {
  Rat
}`;
const enemy = (lines: string) => `${base}${met}
enemy Rat {
  has 5 health
  ${lines}
}`;
const bite = `first turn, Bite
  move Bite {
    deal 1 damage
    next turn, Bite
  }`;

test('a game with no mistakes', () => {
  check(base);
  check(enemy(bite));
  check(`${card('deal 1 damage\n  apply 1 Sore\n  if it has at least 2 Sore, draw 1 card\n  if this defeats it {\n    gain 1 energy\n    heal 1 health\n  }')}${sore}`);
});

test('syntax', () => {
  check(card('deal 6 damages #> 16:syntax'));
  // A name has capitals, so a misspelled word is not taken for one.
  check(card('gian 6 guard #> 3:syntax'));
  check(card('apply 1 sore #> 11:syntax'));
  // Whole phrases have one space between their words.
  check(card('deal 6 damage to  all enemies #> 17:syntax'));
});

test('names', () => {
  check(card('deal 1 damage\n  apply 1 Sleepy #> 11:unresolved\n  add 1 Nothing to your hand #> 9:unresolved'));
  check(card('deal 1 damage\n  Heavy #> 3:unexplained'));
  check(card('deal 1 damage\n  apply 1 Poke #> 11:wrong-kind'));
  check(`${base}
common skill Poke { #> 14:duplicate
  costs 1 energy
  draw 1 card, 2 when upgraded
}`);
  check(`${card('deal 1 damage\n  Brief\n  Brief #> 3:duplicate')}
keyword Brief {
  after you play this {
    it is gone until the next fight
  }
}`);
  check(`${base}
level Hard, adds to Easy { #> 21:unresolved
  changes nothing
}`);
});

test('a card nobody can get', () => {
  check(`${base}
special attack Comet { #> 16:nobody-gets
  costs 1 energy
  deal 9 damage
}
burden Stone { #> 8:nobody-gets
  cannot be played
  does nothing
}
starting skill Hum { #> 16:nobody-gets
  costs 1 energy
  draw 1 card, 2 when upgraded
}
rare skill Sing { #> 1:nobody-gets
  costs 1 energy
  draw 3 cards, 4 when upgraded
}
starting keepsake Coin { #> 19:nobody-gets
  shops cost 5 percent less
}
special keepsake Crown { #> 18:nobody-gets
  shops cost 5 percent less
}`);
  check(base.replace('  otherwise common', '  rare 5 percent of the time #> 3:no-such-card\n  otherwise common'));
});

test('words that nothing uses', () => {
  check(`${base}
bad status Sore { #> 12:never-applied
  hits deal 50 percent more damage to it
}
good status Hope { #> 13:never-applied 13:no-effect
  does nothing until a card uses it
}
keyword Brief { #> 9:unused
  after you play this {
    it is gone until the next fight
  }
}`);
});

test('nothing is without an effect', () => {
  check(`${base}
common skill Empty { #> 14:no-effect
  costs 1 energy, 0 when upgraded
}
keepsake Dust { #> 10:no-effect
}
level Same { #> 7:no-effect
}`);
  check(`${card('apply 1 Sore')}
bad status Sore { #> 12:no-effect
}`);
  check(`${card('deal 1 damage\n  Heavy')}
keyword Heavy { #> 9:no-effect
}`);
  check(card('deal 0 damage #> 8:no-effect'));
  check(`${base}
common skill Odd { #> 14:does-something
  costs 1 energy, 0 when upgraded
  does nothing
  draw 1 card
}`);
});

test('costs and upgrades', () => {
  check(`${base}
common skill Same { #> 14:same-upgraded
  costs 1 energy
  draw 1 card
}
common skill Free { #> 14:needs-cost
  draw 1 card, 2 when upgraded
}
common skill Equal {
  costs 1 energy, 1 when upgraded #> 3:same-upgraded
  draw 1 card, 1 when upgraded #> 3:same-upgraded
  gain 11 guard, 1 when upgraded
}
common attack Often {
  costs 1 energy
  deal 3 damage 2 times, 2 times when upgraded #> 3:same-upgraded
}`);
  check(`${card('add 1 Stone to your hand')}
burden Stone { #> 8:no-upgrades
  costs 1 energy, 0 when upgraded
  does nothing
}
keepsake Coin {
  at the start of every fight, gain 1 guard, 2 when upgraded #> 32:no-upgrades
}`);
});

test('a card that is gone cannot wait', () => {
  check(card('whenever you play a skill, gain 1 guard').replace('Test {', 'Test { #> 15:only-habits'));
  check(card('draw 1 more card every turn').replace('Test {', 'Test { #> 15:only-habits'));
  check(card('at the start of every fight, gain 1 guard #> 3:wrong-place', 'habit'));
  check(card('shops cost 5 percent less #> 3:wrong-place', 'habit'));
  check(`${base}
keepsake Coin {
  if you still hold this at the end of your turn, gain 1 guard #> 3:wrong-place
}`);
});

test('to whom', () => {
  check(card('at the start of your turn, deal 1 damage #> 30:to-whom', 'habit'));
  check(card('at the start of your turn, gain 1 guard to all enemies #> 43:syntax', 'habit'));
  check(card('deal 1 damage to the attacker #> 3:to-whom'));
  check(card('deal 1 damage\n  it loses all guard'));
  check(card('at the start of your turn, if you have at least 3 guard, draw 1 card', 'habit'));
  check(`${card('at the start of your turn, if it has Sore, draw 1 card #> 3:to-whom', 'habit')}${sore.replace('Sore {', 'Sore { #> 12:never-applied')}`);
  check(card('at the start of your turn, it loses 1 health #> 3:to-whom', 'habit'));
  check(card('it loses 1 energy #> 14:wrong-place'));
  check(card('everyone on its side gains 1 guard #> 3:to-whom'));
  check(card('if this defeats it, draw 1 card').replace('Test {', 'Test { #> 15:to-whom'));
  check(`${card('apply 1 Hope #> 11:warning-helps-them')}
good status Hope {
  its hits deal 1 more damage for each Hope
}`);
  check(enemy(bite.replace('deal 1 damage', 'deal 1 damage to all enemies #> 19:to-whom')));
  check(enemy(bite.replace('deal 1 damage', 'the attacker loses 1 health #> 5:to-whom')));
});

test('lines in the wrong place', () => {
  check(enemy(bite.replace('deal 1 damage', 'draw 1 card #> 5:wrong-place\n    gain 1 energy #> 12:wrong-place')));
  check(`${card('call 1 Rat #> 3:wrong-place')}${met}\nenemy Rat {\n  has 5 health\n  ${bite}\n}`);
  check(card('gain 5 health #> 10:say-heal'));
  check(`${card('apply 1 Sore')}
bad status Sore {
  draw 1 more card every turn #> 3:wrong-place
}
level Hard {
  draw 1 more card every turn #> 3:wrong-place
}
keepsake Coin {
  hits deal 5 percent more damage to it #> 3:wrong-place
}`);
});

test('enemies that get stuck', () => {
  check(`${base}${met}
enemy Rat { #> 7:needs-health 7:stuck
}
enemy Cat { #> 7:never-met
  has 5 health
  first turn, Wait 0 percent of the time, otherwise Nap #> 20:no-chance 53:unresolved
  the first time below 100 percent health, plan Wait instead
  move Wait { #> 8:stuck 8:no-effect
  }
  move Hiss { #> 8:never-used
    does nothing
    next turn, Wait
  }
  move Wait { #> 8:duplicate 8:never-used
    does nothing #> 5:x
    next turn, Wait
  }
}`.replace(' #> 5:x', ''));
  check(enemy(bite.replace('deal 1 damage', 'deal 1 damage\n    does nothing').replace('move Bite {', 'move Bite { #> 8:does-something')));
});

test('the road', () => {
  check(`${base}
the road {
  a fight or a rest #> 5:nothing-there 14:nothing-there
}
easy fights { #> 1:never-met
  Rat #> 3:unresolved
}
after a fight {
  gain 1 to 2 coins
}`);
  check(`${enemy(bite).replace('  a last fight', '  a last fight or an easy fight #> 22:no-reward')}
easy fights {
  Rat
}`);
});

test('events and shops', () => {
  check(`${base}
event The Gate { #> 7:needs-words 7:no-way-out
  choose "Pay" {
    costs 5 coins
    heal 1 health
  }
  choose "Pay" { #> 10:duplicate 10:no-effect
    costs 5 coins
  }
}
event The Well {
  says "It is deep."
  choose "Look" {
    120 percent of the time { #> 5:no-chance
      find Old Crown #> 12:unresolved
    }
    otherwise {
      nothing happens
    }
  }
}
every shop {
  sells 1 rare card, for 5 to 6 coins each #> 11:nobody-gets
  sells 1 common card, for 5 to 6 coins each
  sells 2 common cards, for 7 to 8 coins each #> 11:duplicate
}`);
});

test('heroes, turns and limits', () => {
  check(`${base}
hero Bo { #> 6:needs-health 6:needs-cards
}
every turn { #> 1:needs-step
  play cards
  play cards #> 3:duplicate
}
every fight { #> 1:needs-limit
  hold at most 9 cards
}`);
});

test('a game over several files', () => {
  check(card('apply 1 Sore'), sore);
  check(card('apply 1 Sore'), sore.replace('Sore', 'Poke').replace('bad status Poke', 'bad status Sore'));
});
