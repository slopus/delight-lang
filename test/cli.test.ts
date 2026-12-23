// The commands: what they write, print and exit with.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

const root = join(import.meta.dirname, '..');
mkdirSync(join(root, '.context'), { recursive: true });
const dir = mkdtempSync(join(root, '.context/cli-'));
after(() => rmSync(dir, { recursive: true }));
cpSync(join(root, 'examples'), join(dir, 'examples'), { recursive: true });

function run(args: string[], input = ''): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(process.execPath, [join(root, 'src/cli.ts'), ...args], { cwd: dir, input, encoding: 'utf8' });
}
const example = (name: string) => readFileSync(join(root, 'examples', name), 'utf8');

test('format', () => {
  const file = join(dir, 'examples/todos/app.delight');
  const messy = example('todos/app.delight').replace(/^( +\w+): /gm, '$1 :  ');
  writeFileSync(file, messy);
  const checked = run(['format', '--check']);
  assert.deepEqual([checked.status, checked.stdout], [1, 'examples/todos/app.delight\n']);
  assert.equal(readFileSync(file, 'utf8'), messy);
  assert.equal(run(['format', 'examples']).status, 0);
  assert.equal(readFileSync(file, 'utf8'), example('todos/app.delight'));
  assert.equal(run(['format', '--check']).status, 0);
  assert.equal(run(['format', '-'], messy).stdout, example('todos/app.delight'));
  const broken = run(['format', '-'], 'use "delight/api"\napi {');
  assert.deepEqual([broken.status, broken.stdout], [1, '']);
  assert.match(broken.stderr, /^stdin:2:6: /);
});

test('verify', () => {
  const good = run(['verify']);
  // The examples have blocks of their own; files that do not import each other do not clash.
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /^\d+ files and \d+ definitions? verified\n$/);
  assert.equal(run(['verify', 'delight/api', 'delight/store']).stdout, '2 definitions verified\n');

  mkdirSync(join(dir, 'bad/dsl'), { recursive: true });
  writeFileSync(join(dir, 'bad/a.delight'), 'use "delight/api"\napi a { type T = Nope }\n');
  writeFileSync(join(dir, 'bad/b.delight'), 'use "delight/api"\nimport "a.delight"\napi a { }\n');
  writeFileSync(join(dir, 'bad/dsl/dsl.yaml'), 'module: x\ngrammar: x.ohm\nstart: X\n');
  const bad = run(['verify', 'bad']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^bad\/dsl\/x.ohm: cannot read|^bad\/dsl\/x.ohm: ENOENT/m);
  assert.match(bad.stderr, /^bad\/a.delight:2:18: error\[unresolved\]/m);
  assert.match(bad.stderr, /^bad\/b.delight:3:1: error\[duplicate-block\]/m);
  rmSync(join(dir, 'bad'), { recursive: true });
});

test('generate', () => {
  assert.equal(run(['generate', 'examples/todos/app.delight']).stdout, example('todos/app.json'));
  assert.equal(run(['generate', '--yaml', 'examples/flags/app.delight']).stdout, example('flags/app.yaml'));
  assert.equal(run(['generate', '-o', 'out/app.yaml', 'examples/flags/app.delight']).stdout, '');
  assert.equal(readFileSync(join(dir, 'out/app.yaml'), 'utf8'), example('flags/app.yaml'));
  assert.equal(run(['generate', '-o', 'grammars', 'delight/api', './examples/flags/flags']).status, 0);
  for (const name of ['delight', 'delight_api', 'acme_flags']) assert.ok(existsSync(join(dir, 'grammars', name, 'src/parser.c')));
});

test('wrong use', () => {
  for (const args of [[], ['nope'], ['verify', 'nope'], ['format', '--nope'], ['generate'], ['generate', 'examples'], ['generate', 'delight/api']]) {
    const r = run(args);
    assert.deepEqual([r.status, r.stdout], [2, ''], args.join(' '));
    assert.match(r.stderr, /usage: delight <command>/);
  }
  assert.equal(run(['--help']).status, 0);
});
