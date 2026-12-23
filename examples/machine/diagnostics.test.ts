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
  const source = `use "./machine"${imported === undefined ? '' : ' import "other.delight"'}\nmachine m {\n${body}\n}\n`
    .split('\n')
    .map((line, i) => {
      const [code, marks = ''] = line.split('#>');
      for (const mark of marks.split(/\s+/).filter(Boolean)) expected.push(`${i + 1}:${mark}`);
      return code!.trimEnd();
    })
    .join('\n');
  const read = () => `use "./machine"\nmachine other {\n${imported}\n}\n`;
  const actual = compile(source, { file, read }).diagnostics.map(
    (d) => `${d.range.start.line}:${d.range.start.column}:${d.severity === 'warning' ? 'warning-' : ''}${d.code}`,
  );
  assert.deepEqual(actual.sort(), expected.sort(), source);
}

/** The words the cases below use, each one used by `state a`. */
const words = `
  hears from a test {
    go, with size
    stop
  }
  can do {
    beep
  }
  a size is number`;

test('a machine with no mistakes', () => {
  check(`
  state a {
    knows size
    on go -> b
    at the start, beep
  }
  state b { on stop -> a }
  ${words}`);
});

test('syntax', () => {
  check('state a { on go > b } #> 17:syntax');
  check('state a { after soon -> a } #> 17:syntax');
  check('state a { colour red } #> 11:syntax');
  // The words of a name have one space between them.
  check('state a { on go  now -> b } #> 18:syntax');
});

test('unreachable states and parts', () => {
  check(`
  state a { on go -> b }
  state b {
    on stop, beep
    on go -> a
  }
  state c { on go -> a } #> 9:unreachable
  part p { #> 8:unreachable
    state x { on go -> x }
  }
  ${words}`);
});

test('targets that do not exist, or are inside another state', () => {
  check(`
  state a { on go -> nowhere } #> 22:unresolved
  state b { #> 9:unreachable
    on go -> inner
    state inner {
      on stop, beep
      on go -> a
    }
  }
  state c { on go -> inner } #> 9:unreachable 22:unresolved
  state d { on go -> size } #> 9:unreachable 22:wrong-kind
  ${words}`);
});

test('words that nobody declared, or nobody uses', () => {
  check(`
  state a {
    knows weight #> 11:unresolved
    meanwhile, hum #> 16:unresolved
    at the start, shout #> 19:unresolved
    at the end unless gone, beep #> 23:unresolved
    try to fly #> 12:unresolved
    on success -> a
    on failure -> a
    on gone -> a #> 8:unresolved
  }
  hears from a test {
    never, with size #> 5:warning-unhandled
  }
  measures {
    speed, in metres per second #> 5:warning-unhandled
  }
  can do {
    beep
    nothing #> 5:warning-unused
  }
  can do meanwhile {
    sing #> 5:warning-unused
  }
  can try to {
    swim #> 5:warning-unused
  }
  a size is number
  a colour is text #> 5:warning-unused`);
});

test('states with no way out', () => {
  check(`
  state a { on go -> b }
  state b { on stop, beep } #> 9:dead-end
  ${words}`);
  check(`
  state a {
    on stop -> end
    state b { on go -> c }
    state c {
      stays
      at the start, beep
    }
  }
  state end { stays }
  ${words}`);
});

test('attempts say what follows, both ways', () => {
  check(`
  state a {
    try to swim #> 5:outcome
    on success -> b
  }
  state b {
    at the same time, try to { #> 5:outcome
      swim
      sink
    }
    on stop -> a
  }
  state c { #> 9:unreachable
    try to swim
    on success -> a
    on failure -> a
    try to swim #> 5:duplicate
    on success -> a
    on failure -> a
  }
  hears from a test {
    stop
  }
  can try to {
    swim
    sink
  }`);
});

test('two handlers of one event', () => {
  check(`
  state a {
    on go -> a
    on go, beep #> 8:ambiguous
  }
  in any other state {
    on stop, beep
    on stop, beep #> 8:ambiguous
  }
  ${words}`);
});

test('reasons', () => {
  check(`
  state a {
    on go -> b #> 11:reason
    on stop -> b as bored
    after 5 seconds -> b as tired #> 29:unresolved
    after 9 seconds -> a as bored #> 21:reason
  }
  state b {
    knows why, one of {
      bored
      done #> 7:warning-unused
    }
    stays
    at the start, beep
  }
  ${words}`);
});

test('measures are compared in their own unit', () => {
  check(`
  state a {
    when speed is below 10 metres per second -> a
    when speed is at least 20 miles per hour -> a #> 5:unit
    when size is above 10 metres -> a #> 10:wrong-kind
  }
  measures {
    speed, in metres per second
  }
  a size is number #> 5:warning-unused`);
});

test('states and parts do not mix', () => {
  check(`
  state a { #> 9:mixed
    at the same time {
      p
      q
      r #> 7:unresolved
    }
    state b { stays }
  }
  part p {
    state x { stays }
  }
  part q {
    state x { stays }
  }`);
});

test('names', () => {
  check(`
  state a {
    on go -> a
    at the start, beep
  }
  state a { on go -> a } #> 9:duplicate 9:unreachable
  part p { state x { stays } } #> 8:unreachable
  part p { state x { stays } } #> 8:duplicate 8:unreachable
  hears from a test {
    go
    go #> 5:duplicate 5:warning-unhandled
  }
  can do {
    beep, with size
    beep #> 5:duplicate 5:warning-unused
  }
  a size has {
    width is number
    width is number #> 5:duplicate
  }
  a size is number #> 5:duplicate 5:warning-unused`);
});

test('a machine over several files', () => {
  check(
    `
  state a {
    at the same time {
      p
    }
    on go -> b
  }
  state b { on stop -> a }`,
    `
  part p {
    state x { on beep -> x }
  }
  hears from a test {
    go
    stop
    beep
  }`,
  );
});

test('what the checks cannot see', () => {
  // Two states that lead only to each other, a `stays` with no way out around it,
  // and a state that knows a size nobody gives it.
  check(`
  state a { on go -> a }
  state b { on go -> c }
  state c { on stop -> b }
  state d { #> 9:unreachable
    knows size
    stays
    on stop, beep
    on go -> e
  }
  state e {
    knows size
    stays
  }
  ${words}`);
});
