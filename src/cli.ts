#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';

import { version } from './assets.ts';
import { compile, compileFiles } from './compile.ts';
import { loadModule } from './definition.ts';
import { DefinitionError, type Diagnostic } from './diagnostics.ts';
import { format, FormatError } from './format.ts';
import { verifyDefinition, writeTreeSitter } from './tree-sitter.ts';
import { toYaml } from './yaml.ts';

const USAGE = `usage: delight <command>

  delight format [--check] [<path>...]
      Lays out files. --check changes nothing and fails when a file would change.
      \`-\` formats stdin to stdout.

  delight verify [<path>...]
      Reports every problem in files and in the definitions of DSLs.

  delight generate [--yaml] [-o <file>] <file.delight>
      Writes a file's AST as JSON or YAML, to stdout without -o.

  delight generate -o <folder> <definition>...
      Writes the grammars and highlighting of DSLs for editors (tree-sitter).

A path is a .delight file or a folder with some in it; without one it is this
folder. A definition is a folder with a dsl.yaml, or delight/api or
delight/store. The exit code is 1 when there is a problem, 2 on bad usage.`;

/** Wrong use of the command line. */
class UsageError extends Error {}

const DEFINITION = 'dsl.yaml';

function isDefinition(path: string): boolean {
  // The toolkit's own have a name, unless there is something by that path here.
  return existsSync(path) ? existsSync(join(path, DEFINITION)) : path.startsWith('delight/');
}

/** The files and definitions at `paths`, folders searched. */
function find(paths: string[]): { files: string[]; definitions: string[] } {
  const files = new Set<string>();
  const definitions = new Set<string>();
  const search = (dir: string) => {
    if (existsSync(join(dir, DEFINITION))) definitions.add(dir);
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && entry.name !== 'node_modules') search(path);
      } else if (entry.name.endsWith('.delight')) files.add(path);
    }
  };
  for (const path of paths.length ? paths : ['.']) {
    if (!existsSync(path)) {
      if (!isDefinition(path)) throw new UsageError(`${path}: no such file or folder`);
      definitions.add(path);
    } else if (statSync(path).isDirectory()) search(path);
    else files.add(join(path));
  }
  if (files.size + definitions.size === 0) throw new UsageError('no .delight files or definitions here');
  return { files: [...files], definitions: [...definitions] };
}

function report(diagnostics: Diagnostic[], dir: string): boolean {
  for (const d of diagnostics) {
    const { line, column } = d.range.start;
    console.error(`${join(dir, d.file!)}:${line}:${column}: ${d.severity}[${d.code}]: ${d.message}`);
  }
  return diagnostics.some((d) => d.severity === 'error');
}

function count(n: number, what: string): string {
  return `${n} ${what}${n === 1 ? '' : 's'}`;
}

function runFormat(args: string[]): number {
  const { values, positionals } = parse(args, { check: { type: 'boolean' } });
  if (positionals.includes('-')) {
    if (positionals.length > 1 || values['check']) throw new UsageError('`-` stands alone');
    try {
      process.stdout.write(format(readFileSync(0, 'utf8')));
      return 0;
    } catch (e) {
      return formatFailed('stdin', e);
    }
  }
  const { files } = find(positionals);
  let failed = 0;
  let changed = 0;
  for (const file of files) {
    try {
      const before = readFileSync(file, 'utf8');
      const after = format(before, { file });
      if (after === before) continue;
      changed++;
      console.log(file);
      if (!values['check']) writeFileSync(file, after);
    } catch (e) {
      failed += formatFailed(file, e);
    }
  }
  const done = values['check'] ? 'would change' : 'changed';
  console.error(`${changed} of ${count(files.length, 'file')} ${done}${failed ? `, ${failed} could not be read` : ''}`);
  return failed || (values['check'] && changed) ? 1 : 0;
}

function formatFailed(file: string, e: unknown): number {
  if (!(e instanceof FormatError || e instanceof DefinitionError)) throw e;
  const at = e instanceof FormatError ? `:${e.line}:${e.column}` : '';
  console.error(`${file}${at}: ${e.message}`);
  return 1;
}

function runVerify(args: string[]): number {
  const { files, definitions } = find(parse(args, {}).positionals);
  const broken: string[] = [];
  for (const id of definitions) {
    try {
      verifyDefinition(loadModule(id, process.cwd()));
    } catch (e) {
      if (!(e instanceof DefinitionError)) throw e;
      // The message starts with the file it is about, from the root.
      const message = e.message.replaceAll(process.cwd() + '/', '');
      broken.push(message);
      console.error(message);
    }
  }
  const output = compileFiles(files);
  // What is wrong with a definition is said once, not for every file that uses it.
  const said = (d: Diagnostic) => d.code === 'unknown-module' && broken.some((message) => d.message.endsWith(message));
  const failed = report(output.diagnostics.filter((d) => !said(d)), '') || broken.length > 0;
  const errors = output.diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = output.diagnostics.length - errors;
  const what = [
    ...(files.length ? [count(files.length, 'file')] : []),
    ...(definitions.length ? [count(definitions.length, 'definition')] : []),
  ].join(' and ');
  if (!failed) console.log(`${what} verified${warnings ? `, ${count(warnings, 'warning')}` : ''}`);
  return failed ? 1 : 0;
}

function runGenerate(args: string[]): number {
  const { values, positionals } = parse(args, { yaml: { type: 'boolean' }, output: { type: 'string', short: 'o' } });
  const out = values['output'] as string | undefined;
  if (positionals.length === 0) throw new UsageError('generate from what?');
  if (positionals.every(isDefinition)) {
    if (out === undefined) throw new UsageError('say where the grammars go: -o <folder>');
    if (values['yaml']) throw new UsageError('--yaml is for the AST of a .delight file');
    writeTreeSitter(out, positionals.map((id) => loadModule(id, process.cwd())));
    return 0;
  }
  const [file] = positionals;
  if (positionals.length > 1) throw new UsageError('generate takes one .delight file, or definitions');
  if (!existsSync(file!) || statSync(file!).isDirectory()) {
    throw new UsageError(`${file}: neither a .delight file nor a folder with a ${DEFINITION}`);
  }
  const output = compile(readFileSync(file!, 'utf8'), { file: file! });
  const failed = report(output.diagnostics, dirname(relative('', file!)));
  const yaml = values['yaml'] || (out !== undefined && /^\.ya?ml$/.test(extname(out)));
  const text = yaml ? toYaml(output) : `${JSON.stringify(output, null, 2)}\n`;
  if (out === undefined) process.stdout.write(text);
  else {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, text);
  }
  return failed ? 1 : 0;
}

function parse(args: string[], options: ParseArgsOptionsConfig) {
  try {
    return parseArgs({ args, options, allowPositionals: true });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
}

function main([command, ...args]: string[]): number {
  if (command === '--version') console.log(version());
  else if (command === undefined) throw new UsageError('no command');
  else if (['help', '--help', '-h'].includes(command) || args.includes('--help') || args.includes('-h')) console.log(USAGE);
  else if (command === 'format') return runFormat(args);
  else if (command === 'verify') return runVerify(args);
  else if (command === 'generate') return runGenerate(args);
  else throw new UsageError(`unknown command \`${command}\``);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  if (!(e instanceof UsageError || e instanceof DefinitionError)) throw e;
  console.error(e instanceof UsageError ? `${e.message}\n\n${USAGE}` : e.message);
  process.exitCode = e instanceof UsageError ? 2 : 1;
}
