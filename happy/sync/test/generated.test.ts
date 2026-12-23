// The generated reducer is the one its program makes, and a mistake is reported where it is.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../../src/index.ts';
import { generate, typecheck } from '../generator/generate.ts';

const folder = join(import.meta.dirname, '..');
const made = (change = (source: string) => source) => {
  const file = join(folder, 'sync.delight');
  return generate(compile(change(readFileSync(file, 'utf8')), { file }), folder);
};

test('generated/sync.ts is up to date: `npm run sync`', () => {
  assert.equal(made().code, readFileSync(join(folder, 'generated/sync.ts'), 'utf8'));
});

test('a mistake is reported at its line of the program', () => {
  const wrong = (from: string, to: string) => () => {
    const at = (source: string) => source.slice(0, source.indexOf(from) + (from.length - from.trimStart().length)).split('\n').length;
    const line = at(readFileSync(join(folder, 'sync.delight'), 'utf8'));
    let found: string;
    try {
      found = typecheck(made((source) => source.replace(from, to))).join('\n');
    } catch (e) {
      found = (e as Error).message;
    }
    assert.match(found, new RegExp(`sync\\.delight:${line}:`), `${to}: ${found}`);
  };
  wrong('agents <- archivedAgents', 'agents <- archived')();
  wrong('\n  projects\n', '\n  project\n')();
  wrong('api.events.ConfigUpdated', 'api.events.ConfigUpdate')();
  wrong('chiefOfStaff = {', 'agents = {')();
});
