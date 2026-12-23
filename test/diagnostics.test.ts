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
  lazy later: Int from api.a.list { sync: manual, sync: open } #> duplicate-key
  lazy all: Int from api.a.list { sync: manual } #> duplicate
  mutation m(id: String) via api.a.get(id, q: nope) { invalidates: [one, n] } #> unresolved arguments wrong-kind
  screen S(id: String) {
    needs: [one(id), me, later, nothing] #> needs-eager needs-manual unresolved
    prefetch: one(id: id, x: o) #> arguments
  }
  screen S #> duplicate
}
`);
});

test('definitions from a folder', () => {
  const output = compile('use "./flags"\nflags f { flag x: Float = 1 }\n', {
    file: join(import.meta.dirname, '../examples/flags/app.delight'),
  });
  assert.deepEqual(output.uses, [{ keyword: 'flags', module: 'acme/flags' }]);
  assert.deepEqual(
    output.diagnostics.map((d) => [d.code, d.module, d.range.start]),
    [['flag-type', 'acme/flags', { line: 2, column: 19 }]],
  );
});

test('a broken definition is reported, not thrown', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delight-'));
  try {
    writeFileSync(join(dir, 'x.ohm'), 'X <: Base { X = ident* }');
    writeFileSync(join(dir, 'dsl.yaml'), 'module: x\ngrammar: x.ohm\nstart: X\nast:\n  Nope: $0\n');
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
