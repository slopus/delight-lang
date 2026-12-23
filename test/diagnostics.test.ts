// Every mistake is reported with its code on the right line. A case marks
// each expected code after `#>` on the line it is reported on; nothing else
// may be reported.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

test('a check that says nothing the toolkit knows is reported, not ignored', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  const load = (checks: string) => {
    writeFileSync(
      join(dir, 'dsl.yaml'),
      `module: x\ngrammar: x.ohm\nstart: X\nhighlight: { X: { $0: variable } }\nchecks: ${checks}\n`,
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

test('names without a prefix reach imported files, and durations may be words', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  try {
    writeFileSync(
      join(dir, 'x.ohm'),
      'X <: Base { X = Item* Item = Thing | Use Thing = kw<"thing"> ident Time "{" Item* "}" Use = kw<"use"> ident Time = digits unit digits (a number) = digit+ unit = letter+ }',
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
  - { unique: name, on: thing, within: [thing, root], declare: thing }
  - { ref: name, on: use, to: thing, imported: true }
`,
    );
    const files: Record<string, string> = {
      'b.delight': `use "${dir}" as x\nx b { thing far 2 minutes { thing inner 1 day { } } thing both 1 second { } }`,
      'c.delight': `use "${dir}" as x\nx c { thing both 3 hours { } thing near 5 seconds { } }`,
    };
    const output = compile(
      `use "${dir}" as x\nimport "b.delight"\nimport "c.delight"\nx a {\nthing near 1 second { }\nuse near\nuse far\nuse both\nuse inner\nuse nope\n}`,
      { file: '/app/a.delight', read: (path) => files[path.replace('/app/', '')]! },
    );
    assert.deepEqual(output.diagnostics.map((d) => `${d.range.start.line}:${d.code}`), ['8:ambiguous', '9:unresolved', '10:unresolved']);
    assert.match(JSON.stringify(output.blocks), /"far","ms":120000.*"inner","ms":86400000.*"both","ms":10800000/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
