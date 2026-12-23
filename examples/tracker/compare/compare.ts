// Compares tracker.delight and its generator with the service written by hand, and writes the
// numbers into README.md: node compare/compare.ts, or with --check to see if they are up to date.

import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { compile } from '../../../src/index.ts';
import { generate } from '../generator/generate.ts';
import { ModelError } from '../generator/model.ts';
import { changes, type Edit } from './changes.ts';
import { mistakes } from './mistakes.ts';

const dir = join(import.meta.dirname, '..');
const repository = join(dir, '../..');

export interface Size {
  lines: number;
  tokens: number;
}

/** Lines with more than a comment, and the names, numbers, strings and symbols in them. The code
 * inside a template string, such as SQL, counts like any other. */
export function measure(source: string, comments = /\/\/.*|\/\*[\s\S]*?\*\//): Size {
  const token = new RegExp(
    `(?<none>\\s+|${comments.source})|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|[\\p{L}_$][\\p{L}\\p{N}_$]*|\\d[\\w.]*|=>|->|[=!]==?|[<>]=|&&|\\|\\||\\?\\?|\\?\\.|\\.\\.\\.|\\+\\+|--|[+\\-*/]=|.`,
    'gmu',
  );
  const lines = new Set<number>();
  let [at, tokens] = [1, 0];
  for (const m of source.matchAll(token)) {
    if (m.groups!['none'] === undefined) {
      tokens++;
      lines.add(at);
    }
    at += m[0].split('\n').length - 1;
  }
  return { lines: lines.size, tokens };
}

const plus = (a: Size, b: Size): Size => ({ lines: a.lines + b.lines, tokens: a.tokens + b.tokens });
const minus = (a: Size, b: Size): Size => ({ lines: a.lines - b.lines, tokens: a.tokens - b.tokens });
const read = (file: string) => readFileSync(join(dir, file), 'utf8');
const size = (...files: string[]) =>
  files.map((f) => measure(read(f), f.endsWith('.yaml') ? /(?:^|(?<=\s))#.*/ : undefined)).reduce(plus);
const inside = (folder: string) => readdirSync(join(dir, folder)).map((f) => `${folder}/${f}`);

/** The files of `edits` with them made. */
function edited(edits: Edit[]): Map<string, string> {
  const files = new Map<string, string>();
  for (const [file, from, to] of edits) {
    const parts = (files.get(file) ?? read(file)).split(from);
    if (parts.length !== 2) throw new Error(`${file} has this ${parts.length - 1} times: ${from}`);
    files.set(file, parts.join(to));
  }
  return files;
}

const grown = (edits: Edit[]) =>
  [...edited(edits)].map(([file, text]) => minus(measure(text), measure(read(file)))).reduce(plus);

/** Takes `line` out of `lines`, if it is there. */
function take(lines: string[], line: string): boolean {
  const at = lines.indexOf(line);
  if (at >= 0) lines.splice(at, 1);
  return at >= 0;
}

/** How many lines of the new files are not in the old ones. */
const written = (edits: Edit[]) =>
  [...edited(edits)].reduce((sum, [file, text]) => {
    const old = read(file).split('\n');
    return sum + text.split('\n').filter((line) => line.trim() && !take(old, line)).length;
  }, 0);

const build = (source: string) => generate(compile(source, { file: join(dir, 'tracker.delight') }));

/** Writes a version of the example for each entry, and gives the errors the type checker has for it. */
export async function typecheck(versions: Record<string, Map<string, string>>, use?: (dir: string) => Promise<void>): Promise<Record<string, string[]>> {
  const scratch = join(repository, '.context');
  mkdirSync(scratch, { recursive: true });
  const root = mkdtempSync(join(scratch, 'compare-'));
  try {
    for (const [name, files] of Object.entries(versions)) {
      for (const part of ['by-hand', 'generated', 'generator/runtime.ts']) cpSync(join(dir, part), join(root, name, part), { recursive: true });
      for (const [file, text] of files) {
        mkdirSync(dirname(join(root, name, file)), { recursive: true });
        writeFileSync(join(root, name, file), text);
      }
    }
    writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ extends: '../../tsconfig.json', include: ['.'] }));
    const { stdout, error } = spawnSync(process.execPath, [join(repository, 'node_modules/typescript/bin/tsc'), '-p', root, '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
    if (error) throw error;
    const errors: Record<string, string[]> = Object.fromEntries(Object.keys(versions).map((name) => [name, []]));
    for (const line of stdout.split('\n').filter((l) => l.includes('error TS'))) {
      const name = Object.keys(errors).find((n) => line.startsWith(`${n}/`));
      if (!name) throw new Error(line);
      errors[name]!.push(line);
    }
    await use?.(root);
    return errors;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Both versions with a change in them, for `typecheck`. */
export const changed = (name: keyof typeof changes & string) => {
  const { byHand, program } = changes[name]!;
  return new Map([...edited(byHand), ['generated/tracker.ts', build(edited(program).get('tracker.delight')!)]]);
};

const yes = 'found';
const no = '**missed**';

async function mistakeTable(): Promise<string> {
  const errors = await typecheck(Object.fromEntries(mistakes.map((m, i) => [`m${i}`, edited([m.byHand])])));
  let [byHand, program, impossible] = [0, 0, 0];
  const rows = mistakes.map((m, i) => {
    const hand = errors[`m${i}`]!.length > 0;
    if (hand) byHand++;
    let there = no;
    if (typeof m.program === 'string') {
      impossible++;
      there = `cannot be written: ${m.program}`;
    } else {
      try {
        build(edited([m.program]).get('tracker.delight')!);
      } catch (e) {
        if (!(e instanceof ModelError)) throw e;
        program++;
        there = yes;
      }
    }
    return `| ${m.title} | ${hand ? yes : no} | ${there} |`;
  });
  const n = mistakes.length;
  return [
    '| Mistake | By hand, `tsc` | In Delight, `verify` and the generator |',
    '|---|---|---|',
    ...rows,
    `| **Missed, of ${n}** | **${n - byHand}** | **${n - program - impossible}** (${program} found, ${impossible} cannot be written) |`,
  ].join('\n');
}

function sizeTable(): string {
  const byHand = size(...inside('by-hand'));
  const program = size('tracker.delight');
  const definition = size(...inside('service'));
  const generator = size(...inside('generator').filter((f) => !f.endsWith('runtime.ts')));
  const all = [program, definition, generator].reduce(plus);
  const row = (name: string, s: Size) => `| ${name} | ${s.lines} | ${s.tokens} |`;

  const [one, other] = [grown(changes['entity']!.program), grown(changes['entity']!.byHand)];
  const entities = [4, 5, 10, 20, 50];
  const at = (from: Size, each: Size, n: number, unit: keyof Size) => from[unit] + each[unit] * (n - 4);
  const grow = (name: string, from: Size, each: Size, unit: keyof Size) =>
    `| ${name}, ${unit} | ${entities.map((n) => at(from, each, n, unit)).join(' | ')} |`;
  return [
    '| | Lines | Tokens |',
    '|---|---:|---:|',
    row('**By hand**', byHand),
    row('**Delight, everything**', all),
    row('· the program', program),
    row('· the DSL, written once', definition),
    row('· the generator, written once', generator),
    row('The runtime, which both use', size('generator/runtime.ts')),
    '',
    `| Entities | ${entities.join(' | ')} |`,
    `|---|${entities.map(() => '---:|').join('')}`,
    ...(['lines', 'tokens'] as const).flatMap((unit) => [
      grow('By hand', byHand, other, unit),
      grow('Delight, everything', all, one, unit),
      `| **By hand / Delight** | ${entities.map((n) => `${(at(byHand, other, n, unit) / at(all, one, n, unit)).toFixed(1)}x`).join(' | ')} |`,
    ]),
  ].join('\n');
}

function changeTable(): string {
  const cell = (edits: Edit[]) => {
    const files = new Set(edits.map(([file]) => file)).size;
    return `${edits.length} in ${files} ${files === 1 ? 'file' : 'files'} | ${written(edits)} | ${grown(edits).tokens}`;
  };
  return [
    '| Change | By hand: places | lines | tokens | Delight: places | lines | tokens |',
    '|---|---:|---:|---:|---:|---:|---:|',
    ...Object.values(changes).map((c) => `| ${c.title} | ${cell(c.byHand)} | ${cell(c.program)} |`),
  ].join('\n');
}

/** README.md with the numbers as they are now. */
export async function readme(): Promise<string> {
  let text = read('README.md');
  for (const [name, table] of Object.entries({ size: sizeTable, changes: changeTable, mistakes: mistakeTable })) {
    const [start, end] = [`<!-- ${name} -->`, `<!-- /${name} -->`];
    const [from, to] = [text.indexOf(start), text.indexOf(end)];
    if (from < 0 || to < from) throw new Error(`README.md needs ${start} and ${end}`);
    text = `${text.slice(0, from + start.length)}\n${await table()}\n${text.slice(to)}`;
  }
  return text;
}

if (import.meta.main) {
  const next = await readme();
  if (!process.argv.includes('--check')) writeFileSync(join(dir, 'README.md'), next);
  else if (next !== read('README.md')) {
    console.error('README.md is out of date; run npm run examples');
    process.exitCode = 1;
  }
}
