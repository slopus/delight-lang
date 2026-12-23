// Every examples/**/*.delight compiles without diagnostics to the .json and
// .yaml committed next to it. `npm run update-expect` rewrites them.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile, toYaml } from '../src/index.ts';

const root = join(import.meta.dirname, '../examples');
const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.delight'))
  .map((f) => join(root, f));

for (const file of files) {
  test(file.slice(root.length + 1), () => {
    const output = compile(readFileSync(file, 'utf8'), { file });
    assert.deepEqual(output.diagnostics, []);
    const expected = {
      json: `${JSON.stringify(output, null, 2)}\n`,
      yaml: toYaml(output),
    };
    for (const [ext, actual] of Object.entries(expected)) {
      const path = file.replace(/\.delight$/, `.${ext}`);
      if (process.env['UPDATE_EXPECT']) {
        writeFileSync(path, actual);
        continue;
      }
      assert.equal(actual, readFileSync(path, 'utf8'), `${path} is out of date; run npm run update-expect`);
    }
  });
}
