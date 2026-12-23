// node generator/generate.ts tracker.delight generated/tracker.ts

import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

import { compile, type Output } from '../../../src/index.ts';
import * as derives from './derive.ts';
import { emit } from './emit.ts';
import { type Derive, ModelError, toModel } from './model.ts';

/** The code for a program. `more` adds ways to derive; `target` makes something else from the same model. */
export function generate(output: Output, more: Record<string, Derive> = {}, target = emit): string {
  const errors = output.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) throw new ModelError(errors.map((d) => `${d.file}:${d.range.start.line}: ${d.message}`).join('\n'));
  return target(toModel(output, { ...derives, ...more }), basename(output.files.at(-1)!.file ?? 'source'));
}

if (import.meta.main) {
  const [from, to] = process.argv.slice(2) as [string, string];
  try {
    writeFileSync(to, generate(compile(readFileSync(from, 'utf8'), { file: from })));
  } catch (e) {
    if (!(e instanceof ModelError)) throw e;
    console.error(e.message);
    process.exitCode = 1;
  }
}
