#!/usr/bin/env node
import { readFileSync } from 'node:fs';

import { compile } from './compile.ts';
import { toYaml } from './yaml.ts';

const USAGE = `usage: delight [--yaml | --check] <file.delight>

Compiles a Delight file to JSON (or YAML) on stdout. Diagnostics also go to
stderr; the exit code is 1 when there is an error, 2 on bad usage.`;

const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) {
  console.log(USAGE);
  process.exit(0);
}
const yaml = args.includes('--yaml');
const check = args.includes('--check');
const files = args.filter((a) => !a.startsWith('-'));
if (files.length !== 1 || args.some((a) => a.startsWith('-') && !['--yaml', '--check'].includes(a))) {
  console.error(USAGE);
  process.exit(2);
}
const file = files[0]!;
let src: string;
try {
  src = readFileSync(file, 'utf8');
} catch (e) {
  console.error(`${file}: ${(e as Error).message}`);
  process.exit(2);
}

const output = compile(src, { file });
for (const d of output.diagnostics) {
  console.error(`${file}:${d.range.start.line}:${d.range.start.column}: ${d.severity}[${d.code}]: ${d.message}`);
}
if (!check) process.stdout.write(yaml ? toYaml(output) : `${JSON.stringify(output, null, 2)}\n`);
process.exit(output.diagnostics.some((d) => d.severity === 'error') ? 1 : 0);
