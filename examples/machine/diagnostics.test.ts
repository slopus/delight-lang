// Every mistake is reported with its code where it was made. A case marks each
// expected code and its column after `#>` on the line it is reported on;
// nothing else may be reported.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const file = join(import.meta.dirname, 'test.delight');

function check(body: string): void {
  const expected: string[] = [];
  const source = `use "./machine"\nmachine m {\n${body}\n}\n`
    .split('\n')
    .map((line, i) => {
      const [code, marks = ''] = line.split('#>');
      for (const mark of marks.split(/\s+/).filter(Boolean)) expected.push(`${i + 1}:${mark}`);
      return code;
    })
    .join('\n');
  const actual = compile(source, { file }).diagnostics.map(
    (d) => `${d.range.start.line}:${d.range.start.column}:${d.severity === 'warning' ? 'warning-' : ''}${d.code}`,
  );
  assert.deepEqual(actual.sort(), expected.sort(), source);
}

test('a machine with no mistakes', () => {
  check(`
  event go, stop
  state a { on go -> b }
  state b { on stop -> a }`);
});

test('syntax', () => {
  check(`
  event go
  state a { on go > b } #> 19:syntax`);
  check('final a #> 1:syntax');
  check('state a { after soon -> a } #> 17:syntax');
  check('state a { colour red } #> 11:syntax');
});

test('unreachable states', () => {
  check(`
  event go
  state a { on go -> b }
  state b { on go -> a }
  state c { on go -> a } #> 9:unreachable
  final d #> 9:unreachable`);
});

test('targets that do not exist, or are inside another state', () => {
  check(`
  event go
  state a { on go -> nowhere } #> 22:unresolved
  state b { #> 9:unreachable
    on go -> inner
    state inner { on go -> a }
  }
  state c { on go -> inner } #> 9:unreachable 22:unresolved
  state d { on go -> go } #> 9:unreachable 22:wrong-kind`);
});

test('events', () => {
  check(`
  event go(n: Int), never #> 21:warning-unhandled
  state a {
    on gone -> a #> 8:unresolved
    on go(m) -> a #> 5:arguments
  }`);
});

test('states with no way out', () => {
  check(`
  event go
  effect beep
  state a { on go -> b }
  state b { on go do beep } #> 9:dead-end
  `);
  check(`
  event go, stop
  state a {
    on stop -> end
    state b { on go -> c }
    state c { stays }
  }
  final end`);
  check(`
  state a {
    stays
    stays #> 5:duplicate
  }`);
});

test('states that finish', () => {
  check(`
  event go
  state a { #> 9:dead-end
    state b { on go -> c }
    final c
  }`);
  check(`
  event go
  state a {
    done -> z #> 5:never-done
    state b { on go -> b }
  }
  final z`);
});

test('tasks', () => {
  check(`
  task load: Int
  task save #> 8:warning-unused
  state a {
    run load { ok(n) -> b } #> 9:outcome
    run lod { ok -> b failed -> b } #> 9:unresolved
  }
  final b`);
});

test('two handlers of one event', () => {
  check(`
  event go(n: Int)
  state a {
    on go(n) if n > 3 -> b
    on go -> b
    on go -> a #> 8:ambiguous
  }
  final b`);
});

test('arguments', () => {
  check(`
  enum Why { bored, done }
  event go(n: Int)
  effect say(n: Int)
  activity hum(n: Int)
  state a {
    while hum #> 5:arguments
    on go(n) do say(m: n) -> b(why: .bored) #> 17:arguments
    on go(n) if n > 3 do say(n: x) -> b(why: .tired) #> 33:unresolved 47:unresolved
    after 5s -> b #> 17:arguments
    after 9s -> b(why: .done, why: .done) #> 31:duplicate-key
  }
  final b(why: Why)`);
});

test('names', () => {
  check(`
  event go, go #> 13:duplicate 13:warning-unhandled
  effect beep, beep #> 16:duplicate 16:warning-unused
  activity hum(n: Int, n: Int) #> 24:duplicate 12:warning-unused
  state a(p: Nope) { #> 14:unresolved
    enter beep
    on go -> a(p: 1)
    region r { state x { on go -> x } }
    region r { state x { on go -> x } } #> 12:duplicate
  }
  state a { on go -> a(p: 1) } #> 9:duplicate 9:unreachable`);
});

test('cases are found by name alone, so two enums cannot share one', () => {
  check(`
  enum Why { bored }
  enum How { fast, bored } #> 20:duplicate
  event go
  state a { on go -> a }`);
});

test('what the checks cannot see', () => {
  // Two states that lead only to each other, and an outer state that never leads out of `d`.
  check(`
  event go
  state a { on go -> a }
  state b { on go -> c }
  state c { on go -> b }
  state d { stays } #> 9:unreachable`);
});
