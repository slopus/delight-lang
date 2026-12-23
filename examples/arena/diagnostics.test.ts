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
  const source = `use "./arena"${imported === undefined ? '' : ' import "other.delight"'}\narena a\n${body}\n`
    .split('\n')
    .map((line, i) => {
      const [code, marks = ''] = line.split('#>');
      for (const mark of marks.split(/\s+/).filter(Boolean)) expected.push(`${i + 1}:${mark}`);
      return code!.trimEnd();
    })
    .join('\n');
  const read = () => `use "./arena" import "test.delight"\narena other\n${imported}\n`;
  const actual = compile(source, { file, read }).diagnostics.map(
    (d) => `${d.range.start.line}:${d.range.start.column}:${d.severity === 'warning' ? 'warning-' : ''}${d.code}`,
  );
  assert.deepEqual(actual.sort(), expected.sort(), source);
}

/** A hero with one ability of these lines. */
const ability = (lines: string, more = '') => `
hero Ada {
  has 100 health
  moves 5 metres a second
  ability Test {
    cooldown 1 second
    ${lines}
  }
}
when your screen decides a hit {
  look back at most 0.2 seconds
}${more}`;
const poke = `throw a stick 5 metres
    it flies at 10 metres a second
    the first enemy hit takes 5 damage
    starts the moment you press
    if it hit on your screen, it hits`;
const effect = (lines: string, kind = 'bad', time = ' for 1 second') => `
${kind} effect Odd {
  ${lines}
}
pickup Pie {
  whoever takes it is Odd${time}
}
on every map {
  each square is 1 metre wide
  "p" is a Pie
}
map Field {
  "p"
}`.replace('1 metre wide', '1 metres wide');
const again = 'if given again, the longer time counts';
const mode = (take: string, lines: string) => `
mode Race {
  ${take}
  ${lines}
  come back 5 seconds after a defeat
}
on every map {
  each square is 2 metres wide
  "F" is a Flag
}
map Field {
  "F"
}`;
const stand = `to take a Flag {
    stand within 2 metres for 1 second
  }
  it stays yours until they take it`;
const walk = `to take a Flag {
    walk over it
  }
  dropped in a defeat, it goes back after 5 seconds`;
const held = 'score 1 point every second for each Flag you hold';
const home = 'score 1 point when you bring the Flag home';
const wins = `the first team with 5 points wins the round
  the first team with 1 round wins the match`;
const ends = `after 2 minutes, the team with more points wins the round
  if points are equal then, the next point wins`;

test('games with no mistakes', () => {
  check(ability(poke));
  check(effect(`cannot move\n  ${again}`));
  check(mode(stand, `${held}\n  ${wins}\n  ${ends}`));
  check(mode(walk, `${home}\n  ${wins}\n  ${ends}`));
});

test('syntax', () => {
  check(ability(`${poke}\n    trow a ball 5 metres #> 5:syntax`));
  // A name has capitals, so a misspelled word is not taken for one.
  check(ability(poke.replace('takes 5 damage', 'is slow for 1 second')).replace('is slow for 1 second', 'is slow for 1 second #> 28:syntax'));
  // Whole phrases have one space between their words.
  check(ability(poke.replace('first enemy', 'first  enemy').replace('takes 5 damage', 'takes 5 damage #> 5:syntax')));
});

test('names', () => {
  check(effect(`cannot move\n  ${again}`, 'bad', ' for 1 second').replace('is Odd', 'is Even').replace('for 1 second', 'for 1 second #> 23:unresolved').replace('effect Odd {', 'effect Odd { #> 12:never-given'));
  check(ability(poke.replace('takes 5 damage', 'is Sleepy for 1 second #> 28:unresolved')));
  check(ability(poke.replace('takes 5 damage', 'is Ada for 1 second #> 28:wrong-kind')));
  check(`${ability(poke)}
hero Ada { #> 6:duplicate
  has 100 health
  moves 5 metres a second
  ability Test {
    cooldown 1 second
    you heal 5 health
    starts the moment you press
  }
}`);
  check(`every match { #> 1:duplicate
  Red against Blue
  2 players on each team
}
on every map {
  each square is 2 metres wide
  "r" is home for Red
  "b" is home for Blue
}
map Field {
  "rb"
}`.replace('every match { #> 1:duplicate', 'every match {'));
  // One of two files says it a second time.
  check('must react at once { #> 1:duplicate\n  your own steps\n}'.replace('your own steps', 'your own steps #> 3:duplicate'), 'must react at once {\n  your own steps\n}');
});

test('an ability that does nothing', () => {
  check(ability('starts the moment you press').replace('ability Test {', 'ability Test { #> 11:no-effect'));
  check(ability(`throw a stick 5 metres #> 5:no-effect
    it flies at 10 metres a second
    you heal 5 health
    starts the moment you press`));
  check(ability(`lob a stick up to 5 metres
    it lands after 0.5 seconds
    enemies within 2 metres { #> 5:no-effect
    }
    starts the moment you press
    if they dodged on their screen, it misses`));
  check(ability(poke.replace('5 damage', '0 damage #> 31:no-effect')));
  check(ability(`put a kettle here for 5 seconds { #> 11:no-effect
      every second {
      }
    }
    starts the moment you press`));
  check(ability(`choose a friend up to 5 metres away #> 5:no-effect
    you heal 5 health
    starts the moment you press`));
  check(`hero Ada { #> 6:no-effect
  has 100 health
  moves 5 metres a second
}`);
});

test('an ability whose feel is not stated', () => {
  check(ability('you heal 5 health').replace('ability Test {', 'ability Test { #> 11:feel-not-said'));
  check(ability(poke.replace(/ +if it hit.*/, '')).replace('ability Test {', 'ability Test { #> 11:feel-not-said'));
  check(ability(`put smoke here for 5 seconds {
      every second {
        enemies within 2 metres take 5 damage
      }
    }
    starts the moment you press`).replace('ability Test {', 'ability Test { #> 11:feel-not-said'));
  check(ability('you heal 5 health\n    starts the moment you press\n    if they dodged on their screen, it misses #> 5:hits-nobody'));
  check(ability(`${poke} #> 5:needs-look-back`).replace(/\nwhen your screen[\s\S]*?\n}/, ''));
});

test('a line about someone who is not there', () => {
  const on = (lines: string) => check(ability(lines).replace('ability Test {', 'ability Test { #> 11:who-is-it'));
  const feels = 'starts the moment you press\n    if they dodged on their screen, it misses';
  on(`the first enemy hit takes 5 damage\n    ${feels}`);
  on(`every enemy you pass takes 5 damage\n    ${feels}`);
  on('that friend heals 5 health\n    starts the moment you press');
  on(poke.replace('the first enemy hit takes 5 damage', 'the first enemy hit takes 5 damage\n    every enemy hit takes 5 damage'));
  check(ability(`put a kettle here for 5 seconds {
      every second {
        you heal 5 health #> 9:who-is-it
      }
    }
    starts the moment you press`));
});

test('a line in the wrong place', () => {
  check(ability(`${poke}\n    it lands after 1 second #> 20:wrong-place`));
  check(ability('dash 5 metres in 0.5 seconds\n    it flies at 5 metres a second #> 17:wrong-place\n    it is 2 metres wide #> 11:wrong-place\n    starts the moment you press'));
  check(ability('you heal 5 health\n    you stand still while it winds up #> 5:wrong-place\n    starts the moment you press'));
  check(ability(`put a kettle there for 5 seconds {
      every second {
        friends within 2 metres heal 5 health
      }
    }
    starts the moment you press`).replace('ability Test {', 'ability Test { #> 11:wrong-place'));
  check(ability(poke.replace(/\n.*flies.*/, '').replace('5 metres', '5 metres #> 5:needs-flight')));
  check(ability(`lob a stick up to 5 metres #> 5:needs-flight
    enemies within 2 metres take 5 damage
    starts the moment you press
    if they dodged on their screen, it misses`));
});

test('an effect nobody can cause, or that does nothing', () => {
  check(`bad effect Odd { #> 12:never-given\n  cannot move\n  ${again}\n}`);
  check(effect(again).replace('effect Odd {', 'effect Odd { #> 12:no-effect'));
  check(effect(`takes no damage\n  a shield takes the next 5 damage\n  ${again}`, 'good').replace('effect Odd {', 'effect Odd { #> 13:no-effect'));
  check(effect(`moves 120 percent slower #> 9:no-effect\n  ${again}`));
  check(effect('cannot move').replace('effect Odd {', 'effect Odd { #> 12:needs-again'));
  check(effect('cannot move\n  if given again, it adds up, at most 1 times #> 39:no-effect'));
});

test('a stun without an end', () => {
  check(effect(`cannot use abilities\n  ${again} #> 3:never-free`));
  check(effect('cannot use abilities\n  if given again, nothing changes', 'bad', ' #> 23:no-end'));
  check(ability(`put smoke here for 5 seconds {
      every second {
        enemies within 2 metres are Odd for 1 second #> 37:never-free
      }
    }
    starts the moment you press
    if they dodged on their screen, it misses`, '\nbad effect Odd {\n  cannot use abilities\n  if given again, nothing changes\n}'));
});

test('good things for enemies', () => {
  check(ability(poke.replace('takes 5 damage', 'heals 5 health #> 25:warning-helps-them')));
  check(ability(poke.replace('takes 5 damage', 'is Odd for 1 second #> 28:warning-helps-them'), `\ngood effect Odd {\n  moves 5 percent faster\n  ${again}\n}`));
});

test('something hidden that is still shown', () => {
  check('everyone knows {\n  where you are #> 3:hidden-shown\n}');
  check('enemies who see you know {\n  when your abilities are ready #> 3:hidden-shown\n}');
  check('only you know {\n  when your abilities are ready\n}\nyour team always knows {\n  when your abilities are ready #> 3:hidden-shown\n}');
  // It cannot be seen always and never.
  check(effect(`enemies always see them\n  enemies do not see them #> 3:duplicate\n  ${again}`));
});

test('a mode nobody can win', () => {
  const on = (code: string, take: string, lines: string) => check(mode(take, lines).replace('mode Race {', `mode Race { #> 6:${code}`));
  on('cannot-win', stand, `${wins}\n  ${ends}`);
  on('cannot-win', stand, `${held}\n  the first team with 1 round wins the match\n  ${ends}`);
  on('cannot-win', stand, `${held}\n  the first team with 5 points wins the round\n  ${ends}`);
  on('cannot-win', walk, `${held}\n  ${wins}\n  ${ends}`);
  on('cannot-win', stand, `${home}\n  ${wins}\n  ${ends}`);
  on('no-end', stand, `${held}\n  ${wins}`);
  check(mode(stand.replace('Flag {', 'Flag { #> 13:cannot-win'), `${held.replace('Flag', 'Cup')} #> 39:cannot-win\n  ${wins}\n  ${ends}`));
});

test('what a mode needs', () => {
  check(mode(stand.replace(/\n.*stays yours.*/, '').replace('Flag {', 'Flag { #> 3:needs-kept'), `${held}\n  ${wins}\n  ${ends}`));
  check(mode(walk.replace(/\n.*dropped.*/, '').replace('Flag {', 'Flag { #> 3:needs-kept'), `${home}\n  ${wins}\n  ${ends}`));
  check(mode(stand, `${held}\n  ${wins}\n  ${ends}`).replace(/\n.*come back.*/, '').replace('mode Race {', 'mode Race { #> 6:needs-return'));
  check('every match { #> 1:needs-teams\n  3 players on each team\n}');
});

test('maps', () => {
  check('pickup Pie { #> 8:nowhere\n  whoever takes it heals 5 health\n}');
  check('on every map {\n  each square is 2 metres wide\n  " " is open ground\n  "x" is a wall that nothing goes through #> 4:nowhere\n}\nmap Field {\n  "  ? " #> 6:unknown-square\n}');
  check('on every map {\n  each square is 2 metres wide\n  "p" is a Pie #> 12:no-use\n}\nmap Field {\n  "p"\n}');
  check('every match {\n  Red against Blue #> 3:no-home 15:no-home\n  2 players on each team\n}');
  check('on every map { #> 1:needs-size\n  " " is open ground\n}\nmap Field {\n  " "\n}');
  check('map Field { #> 5:no-effect\n}');
});

test('wishes that no network can grant', () => {
  check('must react at once {\n  who gets hurt #> 3:own-judge\n}');
  check('must react at once {\n  the steps of others #> 3:not-possible\n}');
  check('may arrive late {\n  who scores, by 1 second #> 3:own-judge\n  the steps of others #> 3:needs-time\n}');
  check('must be fair above all {\n  who scores, by 1 second #> 18:wrong-place\n}');
  check('must react at once {\n  your own steps\n}\nmust be fair above all {\n  your own steps #> 3:duplicate\n}');
});

test('things that have to be said', () => {
  check(`hero Ada { #> 6:needs-health 6:needs-speed
  ability Test { #> 11:needs-cooldown
    you heal 5 health
    starts the moment you press
  }
}`);
  check('you see an enemy { #> 1:needs-distance\n  with no wall between you\n}');
  check('when your screen was wrong { #> 1:needs-distance\n  beyond that, jump there\n}');
  check('when a player is gone { #> 1:needs-time\n  their hero stands still\n}');
});

test('times are whole steps', () => {
  check(ability(poke).replace('cooldown 1 second', 'cooldown 0.33 seconds #> 14:between-steps'));
  check('may arrive late {\n  the steps of others, by 0.12 seconds #> 27:between-steps\n}');
  check('when a player is gone {\n  notice after 3.01 seconds without a signal #> 16:between-steps\n}');
});
