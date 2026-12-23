import assert from 'node:assert/strict';
import { test } from 'node:test';

import { measure, update } from '../scripts/measure.ts';

test('comments and blank lines are not measured', () => {
  assert.deepEqual(measure('// a\n\n/* b\n c */\nlet x = "a // b"; // c\n'), { lines: 1, tokens: 5 });
  assert.deepEqual(measure('a: 1 # note\n# note\nb: "#x"\n', '#'), { lines: 2, tokens: 6 });
  assert.deepEqual(measure('`a\nb`'), { lines: 2, tokens: 1 });
});

test('the numbers in the examples are up to date', () => {
  assert.deepEqual(update(true), [], 'run npm run measure');
});
