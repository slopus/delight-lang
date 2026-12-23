// Every examples/**/*.delight compiles without diagnostics. A program has its
// output, .json and .yaml, next to one of its files: that has every file it
// imports in it. `npm run update-expect` rewrites them; for a new program, make
// an empty .json first.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

import { compile, toYaml } from '../src/index.ts';

const root = join(import.meta.dirname, '../examples');
const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.delight'))
  .map((f) => join(root, f));
const covered = new Set<string>();

for (const file of files) {
  test(file.slice(root.length + 1), () => {
    const output = compile(readFileSync(file, 'utf8'), { file });
    assert.deepEqual(output.diagnostics, []);
    const json = file.replace(/\.delight$/, '.json');
    if (!existsSync(json)) return;
    for (const f of output.files) covered.add(resolve(dirname(file), f.file!));
    const expected = { [json]: `${JSON.stringify(output, null, 2)}\n`, [json.replace(/json$/, 'yaml')]: toYaml(output) };
    for (const [path, actual] of Object.entries(expected)) {
      if (process.env['UPDATE_EXPECT']) writeFileSync(path, actual);
      else assert.equal(actual, readFileSync(path, 'utf8'), `${path} is out of date; run npm run update-expect`);
    }
  });
}

test('every file is in some output', () => {
  assert.deepEqual(files.filter((f) => !covered.has(f)), []);
});
