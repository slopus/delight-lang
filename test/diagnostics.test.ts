// Every mistake is reported with its code on the right line. A case marks
// each expected code after `#>` on the line it is reported on; nothing else
// may be reported.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile, DefinitionError, loadDefinition } from '../src/index.ts';

function check(src: string): void {
  const expected: string[] = [];
  const clean = src
    .split('\n')
    .map((line, i) => {
      const [code, marks = ''] = line.split('#>');
      for (const mark of marks.split(/\s+/).filter(Boolean)) expected.push(`${i + 1}:${mark}`);
      return code;
    })
    .join('\n');
  const actual = compile(clean).diagnostics.map((d) => `${d.range.start.line}:${d.code}`);
  assert.deepEqual(actual.sort(), expected.sort(), clean);
}

const prelude = 'use "delight/api"\nuse "delight/store"\n';

test('host', () => {
  check(`use "delight/api"
use "delight/nope" #> unknown-module
use "delight/api" #> duplicate-use
api a { }
api a { } #> duplicate-block
ui main { } #> unknown-keyword
`);
});

test('host syntax', () => {
  check(`use "delight/api"
api b { #> syntax`);
});

test('syntax inside a block', () => {
  check(`${prelude}api a {
  type T { a String } #> syntax
}
store s { lazy x: Int from a.b { colour: red } } #> syntax
`);
});

test('api types', () => {
  check(`${prelude}api a {
  type T {
    a: Strng #> unresolved
    a: Int #> duplicate
    m: Map<String> #> arguments
    p: Page #> arguments
    q: Page<Int, Int> #> arguments
    o: Int? = null
    u?: "a" | 1 | { x: Int, x: Int } | Nope? #> duplicate unresolved
    "content-type": Bytes
    x: String @nope #> unknown-attribute
    e: Size
  }
  type Page<T> { items: [T] }
  enum Size { s, m }
  enum Dup { a, b = "a" } #> duplicate
  error Odd 200 { } #> status
  type T = Int #> duplicate
  enum Odd { x } #> duplicate
}
`);
});

test('api endpoints', () => {
  check(`${prelude}api a {
  error Gone 410
  type Gone2 { }
  endpoint get: GET "/x/{id}" { #> path-param
    path other: String #> path-param
    body Int #> body-on-get
    returns Int
    errors Gone, Missing, Gone2 #> unresolved wrong-kind
  }
  endpoint get: GET "/y/{a}" { path a: String? returns Int } #> duplicate path-optional
  endpoint none: DELETE "/z" { } #> returns
  endpoint bad: POST "z" { returns 204 Int } #> path status
  endpoint fail: POST "/f" { returns 404 } #> status
  endpoint two: POST "/t" { body Int body Int returns 200 } #> duplicate
  endpoint many: PUT "/m/{*rest}" { path rest: String header "If-Match": String returns 200 Int returns 202 returns 202 Int } #> duplicate
  endpoint live: GET "/s" { returns stream Int upgrade: sse }
  errors Gone, Nah #> unresolved
}
`);
});

test('store', () => {
  check(`${prelude}api a {
  type T { id: String }
  endpoint list: GET "/t" { returns [T] }
  endpoint get: GET "/t/{id}" { path id: String returns T }
}
store s {
  state n: Int #> state-default
  state o: Int?
  state t: a.a.T? #> unresolved
  eager me: api.a.T from api.a.list
  lazy all: [api.a.T] from api.a.lst { sync: manual } #> unresolved
  lazy one(id: String): api.a.Tee from api.a.get(id) { stale: 30s } #> unresolved
  lazy two(id: String, id: Int): Int from api.a.get(id) { sync: manual } #> duplicate
  lazy orphan: Int from api.a.T #> never-synced wrong-kind
  state empty: [String] = []
  lazy later: Int from api.a.list { sync: manual, sync: open } #> duplicate-key
  lazy all: Int from api.a.list { sync: manual } #> duplicate
  mutation m(id: String) via api.a.get(id, q: nope) { invalidates: [one, n] } #> unresolved arguments arguments wrong-kind
  screen S(id: String) {
    needs: [one(id), me, later, nothing] #> needs-eager needs-manual unresolved
    prefetch: one(id: id, x: o) #> arguments
  }
  screen S #> duplicate
}
`);
});

test('store: live, derived, actions', () => {
  check(`${prelude}api a {
  type T { id: String }
  type T2 { id: String }
  event Changed "t.changed": { id: String }
  event Again "t.changed": T2 #> duplicate
  endpoint list: GET "/t" { returns [T] }
  endpoint stream: GET "/s" { returns stream T2 }
}
store a {
  scope: server
  type Mode = "list" | "board"
  state mode: Mode = "list"
  state drafts(id: String, at?: Int): String = ""
  eager all: [api.a.T] from api.a.list { live: api.a.Changed, refetch: [api.a.Nope, api.a.list] } #> unresolved wrong-kind
  derived shown(id: String): [api.a.T] from [all, mode, drafts(id), drafts(id, at: 1), m, nah] #> wrong-kind unresolved
  action m(mode: Mode) changes mode
  action clear() changes [drafts, b] #> arguments unresolved
}
store b {
  derived x: Int from [store.a.shown(id: "1"), store.a.shown] #> arguments
  screen S { needs: [x, store.a.shown(id: "2")] }
}
`);
});

test('store: arguments of endpoints, and `..`', () => {
  check(`${prelude}api a {
  type T { id: String }
  endpoint list: GET "/t" { query cursor?: String returns [T] }
  endpoint put: PUT "/t/{id}" { path id: String header "If-Match": String body T returns T }
  endpoint ping: POST "/ping" { body { at: Int }? returns 204 }
}
store s {
  lazy all: [api.a.T] from api.a.list(nope: 1) #> arguments
  lazy page(kind: String, cursor: String): [api.a.T] from api.a.list(cursor)
  derived held(kind: String): Int from [page(kind, ..), page(..)]
  derived bad(kind: String): Int from [page(kind), page(size: 1, ..)] #> arguments arguments
  mutation put(id: String, t: api.a.T, version: String) via api.a.put(id, "If-Match": version, body: t) {
    optimistic: [page(..), all]
  }
  mutation putAny(id: String, t: api.a.T) via api.a.put(id, body: t) #> arguments
  mutation putNone(id: String, version: String) via api.a.put(id, "If-Match": version) #> arguments
  mutation ping via api.a.ping
  mutation pingAt(at: Int) via api.a.ping(body: { at: at })
  screen S(kind: String) { needs: [all, page(kind, ..)] } #> arguments
}
`);
});

function program(files: Record<string, string>) {
  return compile(files['main.delight']!, {
    file: '/app/main.delight',
    read: (path) => {
      const text = files[path.replace('/app/', '')];
      if (text === undefined) throw new Error('no file');
      return text;
    },
  });
}

test('imports: names reach through imports, circular ones included', () => {
  const output = program({
    'main.delight': 'use "delight/api"\nimport "./x/a.delight"\napi main { type M = api.b.B }\n',
    'x/a.delight': 'use "delight/api"\nimport "./b.delight"\napi a { type A = api.b.B }\n',
    'x/b.delight': 'use "delight/api"\nimport "./a.delight"\napi b { type B { a?: api.a.A } }\n',
  });
  assert.deepEqual(output.diagnostics, []);
  assert.deepEqual(output.files.map((f) => [f.file, f.imports]), [
    ['x/b.delight', ['x/a.delight']],
    ['x/a.delight', ['x/b.delight']],
    ['main.delight', ['x/a.delight']],
  ]);
  assert.deepEqual(output.blocks.map((b) => [b.name, b.file]), [
    ['b', 'x/b.delight'],
    ['a', 'x/a.delight'],
    ['main', 'main.delight'],
  ]);
});

test('imports: problems are reported in their own file', () => {
  const output = program({
    'main.delight':
      'use "delight/api"\nimport "./a.delight"\nimport "./a.delight"\nimport "./nope.delight"\napi main { }\n',
    'a.delight': 'use "delight/api"\napi main { type A = api.main.Nope }\n',
  });
  assert.deepEqual(output.diagnostics.map((d) => [d.file, d.range.start.line, d.code]), [
    ['a.delight', 2, 'unresolved'],
    ['main.delight', 3, 'duplicate-import'],
    ['main.delight', 4, 'unknown-import'],
    ['main.delight', 5, 'duplicate-block'],
  ]);
});

test('definitions from a folder', () => {
  const output = compile('use "./flags"\nflags f { flag x: Float = 1 }\n', {
    file: join(import.meta.dirname, '../examples/flags/app.delight'),
  });
  assert.deepEqual(output.files[0]?.uses, [{ keyword: 'flags', module: 'acme/flags' }]);
  assert.deepEqual(
    output.diagnostics.map((d) => [d.code, d.module, d.range.start]),
    [['flag-type', 'acme/flags', { line: 2, column: 19 }]],
  );
});

test('a broken definition is reported, not thrown', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  try {
    writeFileSync(join(dir, 'x.ohm'), 'X <: Base { X = ident* }');
    writeFileSync(join(dir, 'dsl.yaml'), 'module: x\ngrammar: x.ohm\nstart: X\nhighlight: {}\nast:\n  Nope: $0\n');
    assert.throws(() => loadDefinition(dir), DefinitionError);
    const output = compile(`use "${dir}"\nx { }\n`);
    assert.deepEqual(
      output.diagnostics.map((d) => d.code),
      ['unknown-module', 'unknown-keyword'],
    );
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('shared names, names inside what another name means, and names as words', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  const codes = (src: string) =>
    compile(src.replace('"x"', `"${dir}"`), { file: join(dir, 'main.delight') }).diagnostics.map(
      (d) => `${d.file}:${d.range.start.line}:${d.range.start.column} ${d.code}`,
    );
  try {
    writeFileSync(
      join(dir, 'x.ohm'),
      'X <: Base { X = (Thing | View)*  Thing = kw<"thing"> ident "{" Part* "}"  Part = ident  View = kw<"view"> ident "{" Use* "}"  Use = ident }',
    );
    writeFileSync(
      join(dir, 'dsl.yaml'),
      `module: x
grammar: x.ohm
start: X
ast:
  X: $0
  Thing: { kind: thing, name: $1, label: { $words: $1 }, names: $3 }
  Part: { kind: name, name: $0 }
  View: { kind: view, about: $1, uses: $3 }
  Use: { kind: use, name: $0 }
checks:
  - { unique: name, on: thing, declare: thing, export: shared }
  - { unique: name, on: name, within: thing, declare: name }
  - { ref: about, on: view, to: thing }
  - { ref: name, on: use, to: name, scope: { of: view, name: about, to: thing } }
highlight: { Thing: { $1: type }, Part: { $0: variable }, View: { $1: type }, Use: { $0: variable } }
`,
    );
    writeFileSync(join(dir, 'other.delight'), `use "${dir}" as x\nx other { thing dueDate { day } }\n`);
    const start = 'use "x" as x\nimport "other.delight"\n';
    assert.deepEqual(codes(`${start}x main { view dueDate { day } thing Mine { day } view Mine { day } }\n`), []);
    assert.deepEqual(codes(`${start}x main { view dueDate { week } }\n`), ['main.delight:3:25 unresolved']);
    // What is wrong is the name of the thing, so its names are not reported too.
    assert.deepEqual(codes(`${start}x main { view nope { day } }\n`), ['main.delight:3:15 unresolved']);
    assert.deepEqual(codes(`${start}x main { thing dueDate { } }\n`), ['main.delight:3:16 duplicate']);
    // Only what a file reaches is shared with it.
    assert.deepEqual(codes('use "x" as x\nx main { view dueDate { day } }\n'), ['main.delight:2:15 unresolved']);
    const [other] = compile(readFileSync(join(dir, 'other.delight'), 'utf8')).blocks;
    assert.equal((other!.ast as { label: string }[])[0]!.label, 'Due date');
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('circles, and values compared with those of what a name means', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  try {
    writeFileSync(
      join(dir, 'x.ohm'),
      `X <: Base { X = Thing*  Thing = kw<"thing"> ident number? For* "{" Use* "}"  For = kw<"for"> ident
        Use = kw<"use"> ident kw<"later">? }`,
    );
    writeFileSync(
      join(dir, 'dsl.yaml'),
      `module: x
grammar: x.ohm
start: X
highlight: { Thing: { $1: variable }, For: { $1: variable }, Use: { $1: variable } }
ast:
  X: $0
  Thing: { kind: thing, name: $1, size: $2, for: $3, uses: $5 }
  For: { kind: for, name: $1 }
  Use: { kind: use, name: $1, later: { $has: $2 } }
checks:
  - { unique: name, on: thing, declare: thing, export: shared }
  - ref: name
    on: use
    to: thing
    compare:
      - { of: thing, ref: size, is: at least, decl: size, unless: { field: later, equals: true }, message: "{here} < {there}" }
      - { of: thing, ref: name, is: one of, decl: "for[*].name", code: not-for }
  - { ref: "uses[*].name", on: thing, to: thing }
  - { cycle: name, on: thing, by: { on: use }, message: "circle {circle}" }
`,
    );
    const main = (body: string, other = '') =>
      compile(`use "${dir}" as x\nimport "o.delight"\nx main {\n${body}\n}`, {
        file: '/app/main.delight',
        read: () => `use "${dir}" as x\nimport "main.delight"\nx o {\n${other}\n}`,
      }).diagnostics.map((d) => `${d.file}:${d.range.start.line}:${d.range.start.column} ${d.code} ${d.message}`);

    assert.deepEqual(main('thing a { use b use c }\nthing b { use c }\nthing c { }'), []);
    // Two checks find it, and it is one mistake.
    assert.deepEqual(main('thing a { use z }'), ['main.delight:4:15 unresolved `z` is not declared here']);
    assert.deepEqual(main('thing a { use a }'), ['main.delight:4:15 cycle circle a -> a']);
    // Once, and in the file that closes it.
    assert.deepEqual(main('thing a { use b }\nthing c { use a }', 'thing b { use c }'), [
      'main.delight:4:15 cycle circle b -> c -> a -> b',
    ]);
    assert.deepEqual(main('thing a { use b }\nthing b { use a use a }'), ['main.delight:5:15 cycle circle a -> b -> a']);

    // Nothing is compared when one of the two has no size, or is for nobody in particular.
    assert.deepEqual(main('thing a 2 { use b use c use d later }\nthing b 2 { }\nthing c { }\nthing d 3 { }'), []);
    assert.deepEqual(main('thing a 2 { use b }', 'thing b 3 { }'), ['main.delight:4:17 compare 2 < 3']);
    assert.deepEqual(main('thing a { use b }\nthing c { use b }\nthing b for a { }'), [
      'main.delight:5:15 not-for c is not one of a, of `b`',
    ]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('a name may have to be declared before it is used, outside of a branch that may be skipped', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  const found = (src: string) =>
    compile(`use "${dir}" as x\n${src}`, { file: join(dir, 'main.delight') }).diagnostics.map(
      (d) => `${d.range.start.line}:${d.range.start.column} ${d.code}: ${d.message}`,
    );
  try {
    writeFileSync(
      join(dir, 'x.ohm'),
      'X <: Base { X = Line*  Line = Gives | Uses | Maybe  Gives = kw<"gives"> ident  Uses = kw<"uses"> ident  Maybe = kw<"maybe"> "{" Line* "}" }',
    );
    writeFileSync(
      join(dir, 'dsl.yaml'),
      `module: x
grammar: x.ohm
start: X
ast:
  Gives: { kind: gives, name: $1 }
  Uses: { kind: uses, name: $1 }
  Maybe: { kind: maybe, does: $2 }
checks:
  - { unique: name, on: gives, declare: fact, export: shared }
  - { ref: name, on: uses, to: fact, after: { branches: [maybe], early: "\`{value}\` comes later" } }
highlight: { Gives: { $1: variable }, Uses: { $1: variable } }
`,
    );
    assert.deepEqual(found('x main { gives a uses a maybe { uses a gives b uses b maybe { uses b } } }\n'), []);
    assert.deepEqual(found('x main { uses a gives a }\n'), ['2:15 early: `a` comes later']);
    assert.deepEqual(found('x main { maybe { gives a } uses a maybe { uses a } }\n'), [
      '2:33 skipped: `a` is declared in a branch that may be skipped',
      '2:48 skipped: `a` is declared in a branch that may be skipped',
    ]);
    // The order of two blocks is not known, but a branch of another block may be skipped too.
    assert.deepEqual(found('x main { uses a }\nx other { gives a }\n'), []);
    assert.deepEqual(found('x main { uses a }\nx other { maybe { gives a } }\n'), [
      '2:15 skipped: `a` is declared in a branch that may be skipped',
    ]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('a check that says nothing the toolkit knows is reported, not ignored', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  const load = (checks: string) => {
    writeFileSync(
      join(dir, 'dsl.yaml'),
      `module: x\ngrammar: x.ohm\nstart: X\nhighlight: { X: { $0: variable } }\nast: { X: { kind: x, name: $0 } }\nchecks: ${checks}\n`,
    );
    return () => loadDefinition(dir);
  };
  try {
    writeFileSync(join(dir, 'x.ohm'), 'X <: Base { X = ident* }');
    assert.doesNotThrow(load('[{ unique: name, on: x }]'));
    for (const [checks, reason] of [
      ['{ unique: name }', /`checks`: expected a list/],
      ['[{ uniqe: name }]', /checks\[0\]: expected one of unique/],
      ['[{ unique: name }, { unique: name, onn: x }]', /checks\[1\] \(unique\): unknown keys onn/],
      ['[{ ref: name }]', /checks\[0\] \(ref\): `to` is missing/],
      ['[{ unused: name }]', /checks\[0\] \(unused\): `by` is missing/],
      ['[{ unique: [name, 3] }]', /`unique` is a path or a list of paths/],
      ['[{ cycle: name, on: x }]', /checks\[0\] \(cycle\): `by` is missing/],
      ['[{ ref: name, to: x, compare: [{ ref: a, is: at least }] }]', /compare\[0\]: `decl` is missing/],
      ['[{ ref: name, to: x, compare: [{ ref: a, is: over, decl: a }] }]', /compare\[0\]: `is` is `at least`, `at most` or `one of`/],
      ['[{ unique: name, export: everywhere }]', /`export` is `true`, `false` or `shared`/],
      ['[{ ref: name, to: x, scope: { of: view } }]', /checks\[0\]\.scope: `name` is missing/],
      ['[{ ref: name, to: x, after: { branch: [a] } }]', /checks\[0\]\.after: unknown keys branch/],
      ['[{ assert: { field: a, equal: 1 } }]', /checks\[0\]\.assert: unknown keys equal/],
      ['[{ assert: { not: { any: [{ filed: a }] } } }]', /checks\[0\]\.assert\.not\.any\[0\]: unknown keys filed/],
      ['[{ unique: name, severity: fatal }]', /`severity` is `error` or `warning`/],
    ] as const) {
      assert.throws(load(checks), (e) => e instanceof DefinitionError && reason.test(e.message), checks);
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('a block may be the rest of its file', () => {
  const output = compile('use "delight/store"\n\n/// Doc.\nstore app // note\n\nstate a: Int = 1\nstate b: { c: Int }?\n');
  assert.deepEqual(output.diagnostics, []);
  const braces = compile('use "delight/store"\n/// Doc.\nstore app {\nstate a: Int = 1\nstate b: { c: Int }?\n}\n');
  assert.deepEqual(output.blocks, braces.blocks);

  check('use "delight/store"\nstore app\nstate a: Nope = 1 #> unresolved\nstate a: Int = 1 #> duplicate\n');
  check('use "delight/store"\nstore app\nstate a: = 1 #> syntax\n');
  check('use "delight/store"\nnope app #> unknown-keyword\nstate a: Int = 1\n');
  // A brace that is never closed is still that mistake.
  check('use "delight/store"\nstore app {\n  state a: Int = 1\n#> syntax');
});

test("names the whole block's node holds are shared too, and durations may be words", () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  try {
    writeFileSync(
      join(dir, 'x.ohm'),
      'X <: Base { X = Item* Item = Thing | Use Thing = kw<"thing"> ident Time "{" Item* "}" Use = kw<"use"> ident Time = digits unit digits (a number) = digit+ ("." digit+)? unit = letter+ }',
    );
    writeFileSync(
      join(dir, 'dsl.yaml'),
      `module: x
grammar: x.ohm
start: X
highlight: { Thing: { $1: variable }, Use: { $1: variable }, digits: number, unit: number }
ast:
  X: { kind: root, items: $0 }
  Thing: { kind: thing, name: $1, ms: $2, items: $4 }
  Use: { kind: use, name: $1 }
  Time: { $duration: $text }
checks:
  - { unique: name, on: thing, within: [thing, root], declare: thing, export: shared }
  - { ref: name, on: use, to: thing }
`,
    );
    const files: Record<string, string> = {
      'b.delight': `use "${dir}" as x\nx b { thing far 2 minutes { thing soon 5 milliseconds { } thing half 0.55 seconds { } thing inner 1 day { } } thing both 1 second { } }`,
      'c.delight': `use "${dir}" as x\nx c { thing both 3 hours { } thing near 5 seconds { } }`,
    };
    const output = compile(
      `use "${dir}" as x\nimport "b.delight"\nimport "c.delight"\nx a {\nthing near 1 second { }\nuse near\nuse far\nuse both\nuse inner\nuse nope\n}`,
      { file: '/app/a.delight', read: (path) => files[path.replace('/app/', '')]! },
    );
    assert.deepEqual(output.diagnostics.map((d) => `${d.range.start.line}:${d.code}`), ['2:duplicate', '5:duplicate', '9:unresolved', '10:unresolved']);
    assert.match(JSON.stringify(output.blocks), /"far","ms":120000.*"soon","ms":5,.*"half","ms":550,.*"inner","ms":86400000.*"both","ms":10800000/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('several paths can be a name together', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  try {
    writeFileSync(join(dir, 'x.ohm'), 'X <: Base { X = Use*  Use = kw<"use"> ident kw<"of"> ident (kw<"by"> ident)? }');
    writeFileSync(
      join(dir, 'dsl.yaml'),
      `module: x
grammar: x.ohm
start: X
ast:
  X: $0
  Use: { kind: use, part: $1, thing: $3, by: $5 }
checks:
  - { unique: [part, thing], on: use }
  - { unique: [part, by], on: use, code: by-twice }
highlight: { Use: { $1: variable, $3: type, $5: variable } }
`,
    );
    const { diagnostics } = compile(
      'use "x"\nx a {\n  use name of cat\n  use name of dog\n  use name of cat\n  use age of cat by me\n  use age of dog by me\n}\n'.replace('"x"', `"${dir}" as x`),
      { file: join(dir, 'main.delight') },
    );
    assert.deepEqual(
      diagnostics.map((d) => `${d.range.start.line}:${d.range.start.column}:${d.code} ${d.message}`),
      ['5:7:duplicate `name cat` is declared twice', '7:7:by-twice `age me` is declared twice'],
    );
  } finally {
    rmSync(dir, { recursive: true });
  }
});

/** Calls `run` with a function that writes files into a folder of its own, and the folder. */
function inFolder(run: (write: (files: Record<string, string>) => void, dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  try {
    run((files) => {
      for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    }, dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

/** A small language: `cue 1`, `cue 2 after 1`, `person Keeper`, `Keeper leaves`. */
const CUES = {
  'cues.ohm': `Cues <: Base {
  Cues = (Cue | Person | Leaves)*
  Cue = kw<"cue"> number After?
  After = kw<"after"> number -- cue
        | kw<"now"> -- now
  Person = kw<"person"> ident
  Leaves = ident kw<"leaves">
}`,
  'dsl.yaml': `module: cues
grammar: cues.ohm
start: Cues
ast:
  Cues: $0
  Cue: { kind: cue, name: $1, after: $2 }
  After_cue: { kind: after, cue: $1 }
  After_now: null
  Person: { kind: person, name: $1 }
  Leaves: { kind: leaves, who: $0 }
checks:
  - { unique: name, on: cue, declare: cue }
  - { unique: name, on: person, declare: person, export: shared }
  - { ref: cue, on: after, to: cue }
  - { ref: who, on: leaves, to: person }
  - unused: name
    on: [cue, person]
    by: { on: [after, leaves] }
    severity: warning
highlight:
  Person: { $1: type }
  Leaves: { $0: type }
`,
};

test('a definition that disagrees with itself is reported with its line', () => {
  inFolder((write, dir) => {
    write(CUES);
    assert.doesNotThrow(() => loadDefinition(dir));
    const cases: [file: 'dsl.yaml' | 'cues.ohm', from: string, to: string, message: string][] = [
      ['dsl.yaml', 'on: after, to', 'on: aftr, to', '14: this `ref` check: nothing has the kind `aftr`; did you mean `after`?'],
      ['dsl.yaml', 'ref: who', 'ref: whom', '15: this `ref` check: `leaves` has no field `whom`; did you mean `who`?'],
      ['dsl.yaml', 'severity: warning', 'message: "nobody uses {nme}"', '16: this `unused` check, in its message: `cue`, `person` have no field `nme`; did you mean `name`?'],
      ['dsl.yaml', 'severity: warning', 'when: { field: name, max: 2 minutes }', '16: this `unused` check: `max` is a number, such as a duration in milliseconds; not `2 minutes`'],
      ['dsl.yaml', 'severity: warning', 'when: { field: name, rule: idnt }', '16: this `unused` check: grammar Cues has no rule `idnt`; did you mean `ident`?'],
      ['dsl.yaml', 'After_now: null', 'After_later: null', '8: the mapping of `After_later`: grammar Cues has no such rule; its cases are After_cue, After_now'],
      ['dsl.yaml', 'who: $0', 'who: $2', '10: the mapping of `Leaves`: `$2` is not there; the rule has children `$0` to `$1`'],
      ['dsl.yaml', 'who: $0', 'who: $dco', '10: the mapping of `Leaves`: unknown template `$dco`; did you mean `$doc`?'],
      ['dsl.yaml', 'who: $0', 'who: { $orr: [$0] }', '10: the mapping of `Leaves`: unknown transform `$orr`; did you mean `$or`?'],
      ['dsl.yaml', 'who: $0', 'who: { $get: $0, field: nam }', '10: the mapping of `Leaves`: nothing has a field `nam`; did you mean `name`?'],
      ['dsl.yaml', 'who: $0', 'who: { $single: $0, kind: preson }', '10: the mapping of `Leaves`: nothing has the kind `preson`; did you mean `person`?'],
      ['dsl.yaml', 'checks:', 'cheks:', '11: unknown key `cheks`; did you mean `checks`?'],
      ['dsl.yaml', 'ref: who', 'reff: who', '15: checks[3]: expected one of unique, ref, same, unused, cycle, assert, not reff, on, to; did you mean `ref`?'],
      ['cues.ohm', 'Cues <: Base', 'Cues', ' the grammar must extend Base: write `Cues <: Base {`'],
      ['cues.ohm', 'Cues <: Base', 'Cues <: Bas', ' there is no grammar `Bas` to extend: write `Cues <: Base {`'],
      ['cues.ohm', 'Person = ', 'Person (somebody = ', ' line 6: this `(` is not closed'],
      ['cues.ohm', 'number After?', 'number (After?', ' line 3: this `(` is not closed'],
      ['dsl.yaml', 'start: Cues', 'start: Cue_s', '3: start rule `Cue_s` is not in grammar Cues; did you mean `Cues`?'],
      ['dsl.yaml', '$1: type', '$1: typ', '21: `highlight` of `Person`, `$1`: unknown colour `typ`; did you mean `type`?'],
    ];
    for (const [file, from, to, message] of cases) {
      assert.ok(CUES[file].includes(from), from);
      write({ ...CUES, [file]: CUES[file].replace(from, to) });
      assert.throws(() => loadDefinition(dir), (e) => {
        assert.equal((e as Error).message.slice(0, dir.length + file.length + message.length + 2), `${join(dir, file)}:${message}`);
        return e instanceof DefinitionError;
      });
    }
  });
});

test('numbers are names too, also with a dot', () => {
  inFolder((write, dir) => {
    write(CUES);
    const src = `use "${dir}" as cues\ncues a {\ncue 1\ncue 2.5 after 1\ncue 3 after 2.5\ncue 4 after 3\ncue 5 after 9\n}\n`;
    assert.deepEqual(
      compile(src).diagnostics.map((d) => `${d.range.start.line} ${d.code}`),
      ['6 unused', '7 unused', '7 unresolved'],
    );
  });
});

test('what follows from another problem is not reported', () => {
  inFolder((write, dir) => {
    const uses = `use "${dir}" as cues\n`;
    write({ ...CUES, 'people.delight': `${uses}cues people { person Keeper person Stranger }\n` });
    const found = (src: string) =>
      compile(uses + src, { file: join(dir, 'main.delight') }).diagnostics.map((d) => `${d.file}:${d.range.start.line} ${d.code}: ${d.message}`);

    assert.deepEqual(found('import "people.delight"\ncues main { Keeper leaves Stranger leaves }\n'), []);
    assert.deepEqual(found('import "people.delight"\ncues main { Keper leaves }\n'), [
      'people.delight:2 unused: `Keeper` is never used',
      'people.delight:2 unused: `Stranger` is never used',
      'main.delight:3 unresolved: `Keper` is not declared here; did you mean `Keeper`?',
    ]);
    // The file, or the block, that may have it could not be read.
    assert.deepEqual(found('import "poeple.delight"\ncues main { Keeper leaves }\n'), ['main.delight:2 unknown-import: cannot read `poeple.delight`']);
    const syntax = found('import "people.delight"\ncues main { Keeper leaves person }\n');
    assert.equal(syntax.length, 1);
    assert.match(syntax[0]!, /^main\.delight:3 syntax/);
    write({ 'people.delight': `${uses}cues people { person }\n` });
    const imported = found('import "people.delight"\ncues main { Keeper leaves }\n');
    assert.equal(imported.length, 1);
    assert.match(imported[0]!, /^people\.delight:2 syntax/);

    // The `use` line is what is wrong, and says where from here.
    write({ 'dsl.yaml': CUES['dsl.yaml'].replace('who: $0', 'who: $7') });
    for (const keyword of ['cues', 'ceus']) {
      const broken = compile(`use "." as cues\n${keyword} a { }\n`, { file: join(dir, 'main.delight'), load: () => loadDefinition(dir) });
      assert.deepEqual(broken.diagnostics.map((d) => d.message), [
        'cannot load `.`: dsl.yaml:10: the mapping of `Leaves`: `$7` is not there; the rule has children `$0` to `$1`',
      ]);
    }
  });
});

test('a misspelled keyword', () => {
  const message = (src: string) => compile(src).diagnostics.map((d) => d.message);
  assert.deepEqual(message('use "delight/store"\nstroe app { }\n'), ['`stroe` is not a module this file uses; did you mean `store`?']);
  assert.deepEqual(message('api a { }\n'), ['`api` is not a module this file uses; add `use "delight/api"`']);
  assert.deepEqual(message('show a { }\n'), ['`show` is not a module this file uses; add a `use` line for it']);
});

test('a definition that may be right loads', () => {
  const cases: [grammar: string, yaml: string][] = [
    // A rule over several lines, a bracket in a string, and a description with an apostrophe.
    ['X = (kw<"play">\n    string (kw<"softly">\n      | kw<"loudly">)? "(")*\n  rest (a person\'s (name) = letter', 'ast: {}'],
    // Base's `{ key: value }` has any fields.
    ['X = kw<"set"> Value', 'ast: { X: { kind: x, opts: $1, shade: { $get: $1, field: shade } } }\nchecks: [{ assert: { field: opts.colour, exists: true }, on: x }]'],
    // Another module may declare a kind of symbol with nearly the same name.
    ['X = string', 'ast: { X: { kind: x, name: $0 } }\nchecks: [{ unique: name, on: x, declare: stage }, { ref: name, on: x, to: state }]'],
    // Kinds from the source.
    ['X = string', 'ast: { X: { kind: { $or: [$0, plain] }, name: $0 } }\nchecks: [{ unique: name, on: loud }]'],
    ['X = string', 'ast: { X: { kind: { $literal: sound }, name: $0 } }\nchecks: [{ unique: name, on: sound }]'],
    // Fields written out.
    ['X = string', 'ast: { X: { kind: x, limits: { $literal: { most: 3 } } } }\nchecks: [{ assert: { field: limits.most, max: 3 }, on: x }]'],
    // Another module may refer to these, or declare one with a size.
    ['X = string', 'ast: { X: { kind: x, name: $0 } }\nchecks: [{ unique: name, on: x, declare: d }, { unused: name, on: x, by: { on: scene } }, { ref: name, on: x, to: d, target: [{ when: { field: size, equals: xl } }] }]'],
    // One of the checks that declare a symbol takes any node.
    ['X = string', 'ast: { X: { kind: x, name: $0, big: true } }\nchecks: [{ unique: name, declare: d }, { ref: name, on: x, to: d, target: [{ when: { field: small, equals: 1 } }] }]'],
  ];
  inFolder((write, dir) => {
    for (const [grammar, yaml] of cases) {
      write({ 'x.ohm': `X <: Base {\n  ${grammar}\n}`, 'dsl.yaml': `module: x\ngrammar: x.ohm\nstart: X\nhighlight: {}\n${yaml}\n` });
      assert.doesNotThrow(() => loadDefinition(dir), `${grammar}\n${yaml}`);
    }
  });
});
