// Compares each example's Delight files with the same thing written by hand,
// and writes the numbers into its README between the `measure` comments:
//
//   npm run measure              rewrite them
//   npm run measure -- --check   fail when one is out of date
//
// Lines are those that are neither blank nor only a comment. Tokens are names,
// numbers, strings and symbols, so that long lines do not look simple.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '../examples');
const START = '<!-- measure -->';
const END = '<!-- /measure -->';

export interface Size {
  lines: number;
  tokens: number;
}

/** The size of `source`; `line` starts a comment that goes on to the end of the line. */
export function measure(source: string, line = '//'): Size {
  const comment = line === '#' ? /(?:^|(?<=\s))#.*/ : /\/\/.*|\/\*[\s\S]*?\*\//;
  const token = new RegExp(
    `(?<comment>${comment.source})|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`|[\\p{L}_$][\\p{L}\\p{N}_$]*|\\d[\\w.]*|(?<space>\\s+)|=>|->|[=!]==?|[<>]=|&&|\\|\\||\\?\\?|\\?\\.|\\.\\.\\.|\\+\\+|--|[+\\-*/]=|.`,
    'gmu',
  );
  let tokens = 0;
  const lines = new Set<number>();
  let at = 1;
  for (const m of source.matchAll(token)) {
    const breaks = m[0].split('\n').length - 1;
    if (m.groups!['comment'] === undefined && m.groups!['space'] === undefined) {
      tokens++;
      for (let i = 0; i <= breaks; i++) lines.add(at + i);
    }
    at += breaks;
  }
  return { lines: lines.size, tokens };
}

function total(dir: string, wanted: (file: string) => boolean): Size {
  const sum = { lines: 0, tokens: 0 };
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
    if (!wanted(file.replaceAll('\\', '/'))) continue;
    const size = measure(readFileSync(join(dir, file), 'utf8'), file.endsWith('.yaml') ? '#' : '//');
    sum.lines += size.lines;
    sum.tokens += size.tokens;
  }
  return sum;
}

function table(dir: string): string {
  const byHand = total(join(dir, 'by-hand'), (f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
  const delight = total(dir, (f) => f.endsWith('.delight'));
  const definition = total(dir, (f) => f.endsWith('.ohm') || f.endsWith('/dsl.yaml'));
  const ratio = (a: number, b: number) => `${(a / b).toFixed(1)}x`;
  return [
    '| | Lines | Tokens |',
    '|---|---:|---:|',
    `| In Delight | ${delight.lines} | ${delight.tokens} |`,
    `| By hand, in TypeScript | ${byHand.lines} | ${byHand.tokens} |`,
    `| **By hand / Delight** | **${ratio(byHand.lines, delight.lines)}** | **${ratio(byHand.tokens, delight.tokens)}** |`,
    `| The DSL's definition, written once | ${definition.lines} | ${definition.tokens} |`,
  ].join('\n');
}

/** The examples whose README is out of date; rewrites them unless `check`. */
export function update(check: boolean): string[] {
  const stale: string[] = [];
  for (const name of readdirSync(root).sort()) {
    const dir = join(root, name);
    if (!existsSync(join(dir, 'by-hand'))) continue;
    const path = join(dir, 'README.md');
    const readme = readFileSync(path, 'utf8');
    const [start, end] = [readme.indexOf(START), readme.indexOf(END)];
    if (start < 0 || end < start) throw new Error(`${path} needs ${START} and ${END}`);
    const next = `${readme.slice(0, start + START.length)}\n${table(dir)}\n${readme.slice(end)}`;
    if (next === readme) continue;
    stale.push(name);
    if (!check) writeFileSync(path, next);
  }
  return stale;
}

if (import.meta.main) {
  const check = process.argv.includes('--check');
  const stale = update(check);
  for (const name of stale) console.log(`${check ? 'out of date' : 'updated'}: examples/${name}/README.md`);
  if (check && stale.length) process.exitCode = 1;
}
