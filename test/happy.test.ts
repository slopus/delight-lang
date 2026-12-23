// Happy's API and its desktop app's state (happy/) compile without diagnostics.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../src/index.ts';

for (const name of ['api', 'desktop']) {
  test(`happy/${name}.delight`, () => {
    const file = join(import.meta.dirname, `../happy/${name}.delight`);
    const output = compile(readFileSync(file, 'utf8'), { file });
    assert.deepEqual(
      output.diagnostics.map((d) => `${d.file}:${d.range.start.line}: ${d.code}: ${d.message}`),
      [],
    );
    assert.ok(output.blocks.length > 0);
  });
}
