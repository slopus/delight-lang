// `delight format` lays out any DSL and never changes what a file means.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { format, FormatError } from '../src/format.ts';

const root = join(import.meta.dirname, '..');
mkdirSync(join(root, '.context'), { recursive: true });
const temp = mkdtempSync(join(root, '.context/format-'));
after(() => rmSync(temp, { recursive: true }));

function check(before: string, expected: string): void {
  assert.equal(format(before), expected);
  assert.equal(format(expected), expected, 'formatting again changes nothing');
}

test('spaces, indentation and blank lines', () => {
  check(
    `

use   "delight/store"   as  data
import  "x.delight"
/// Doc.
data  s{


 scope:server
     state a :Int   =1 {persist:true}



 state b:[ String ]?
  state c : Map < String ,{a?:Int} > ={}
  mutation m( id :String,n ? : Int) via api.a.b( id,"If-Match" :n,body:{ } )
}`,
    `use "delight/store" as data
import "x.delight"
/// Doc.
data s {
  scope: server
  state a: Int = 1 { persist: true }

  state b: [String]?
  state c: Map<String, { a?: Int }> = {}
  mutation m(id: String, n?: Int) via api.a.b(id, "If-Match": n, body: {})
}
`,
  );
});

test('lines stay where they were broken', () => {
  check(
    `use "delight/api"
api a {
errors
api.b.X,
// more
api.b.Y
type T =
| { kind: "a",
n: Int }
| "b"
type M = Map<String,
| "a"
| "b"
>
endpoint e: POST "/x" { body { a: [
Int
] } returns 204 }
}
`,
    `use "delight/api"
api a {
  errors
    api.b.X,
    // more
    api.b.Y
  type T =
    | { kind: "a",
      n: Int }
    | "b"
  type M = Map<String,
    | "a"
    | "b"
  >
  endpoint e: POST "/x" { body { a: [
    Int
  ] } returns 204 }
}
`,
  );
});

test('comments stay with what they are about', () => {
  check(
    'use "delight/store" // why   \r\nstore s {\r\n\r\n   /// Doc.\r\n   state a: Int = 1   // after\r\n// last\r\n\r\n}\r\n// end',
    'use "delight/store" // why\nstore s {\n  /// Doc.\n  state a: Int = 1 // after\n  // last\n}\n// end\n',
  );
  check('', '');
  check('// only', '// only\n');
});

test('a file that does not parse is refused, with the place', () => {
  const fails = (src: string, line: number, column: number) =>
    assert.throws(() => format(src), (e) => e instanceof FormatError && e.line === line && e.column === column);
  fails('use "delight/store"\nstore s { state }', 2, 17);
  fails('use "delight/store"\nstore s {', 2, 10);
  fails('ui a { }', 1, 1);
});

test('a definition of its own: usual spacing, and what `format` changes', () => {
  const define = (extra: string) => {
    const dir = mkdtempSync(join(temp, 'dsl-'));
    writeFileSync(
      join(dir, 'x.ohm'),
      'X <: Base { X = Item*  Item = kw<"item"> ident "->" ident Args? "!"?  Args = "(" Items<Value> ")" }',
    );
    writeFileSync(join(dir, 'dsl.yaml'), `module: x\ngrammar: x.ohm\nstart: X\nhighlight: { Item: { $1: variable, $3: variable } }\n${extra}`);
    return dir;
  };
  const src = (dir: string, items: string) => `use "${dir}" as x\nx {\n${items}\n}\n`;
  const plain = define('');
  // A symbol Delight knows nothing of stays as it was written.
  assert.equal(format(src(plain, 'item a->b( 1 ,2 ) !\nitem  a  ->  b')), src(plain, '  item a->b(1, 2) !\n  item a -> b'));
  const own = define('format: { Item: { $2: spaced, $5: attached } }');
  assert.equal(format(src(own, 'item a->b( 1 ) !')), src(own, '  item a -> b(1)!'));
  assert.throws(() => format(src(define('format: { Item: { $2: wide } }'), '')), FormatError);
  // Joining the words would make another one.
  const wrong = define('format: { Item: { $1: joined } }');
  assert.throws(() => format(src(wrong, 'item a->b')), /would change what it means/);
});

test('a block that is the rest of its file is not indented', () => {
  check(
    'use "delight/store"\n///  Doc.\nstore   app   // note\n\n\n\n  state a:Int=1\nstate b:Int=2{persist:true}',
    'use "delight/store"\n///  Doc.\nstore app // note\n\nstate a: Int = 1\nstate b: Int = 2 { persist: true }\n',
  );
  check('use "delight/store"\nstore app', 'use "delight/store"\nstore app\n');
});
