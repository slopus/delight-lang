// Loads DSL definitions: a folder with `dsl.yaml`, an Ohm grammar extending
// Base, an AST mapping and checks. See docs/definitions.md.

import { join, resolve } from 'node:path';

import * as ohm from 'ohm-js';
import { LineCounter, parseDocument } from 'yaml';

import { readText, ROOT } from './assets.ts';
import { type Check, readChecks } from './checks.ts';
import { inconsistencies, type Place } from './consistency.ts';
import { DefinitionError, didYouMean } from './diagnostics.ts';
import { type Format, readFormat } from './format.ts';
import { readHighlight, type RuleHighlight } from './highlight.ts';
import type { Template } from './lower.ts';
import { type Syntax, type SyntaxSource, toSyntax } from './syntax.ts';

export interface Definition {
  /** What `use` lines name it by, such as `delight/store`. */
  module: string;
  /** The folder it was loaded from. */
  path: string;
  description: string | null;
  grammar: ohm.Grammar;
  start: string;
  ast: Record<string, Template>;
  checks: Check[];
  /** Its grammar and colours, for tree-sitter. */
  syntax: Syntax;
  /** Spaces around symbols, where they are not the usual ones. */
  format: Format;
}

/** The folder holding the definitions that ship with the toolkit. */
export const BUILTIN_DIR = join(ROOT, 'dsl');

interface Base {
  namespace: ohm.Namespace;
  ast: Record<string, Template>;
  checks: Check[];
  highlight: Map<string, RuleHighlight>;
  format: Format;
}

let base: Base | undefined;

function loadBase() {
  if (base) return base;
  const dir = join(BUILTIN_DIR, 'base');
  const namespace = grammarsOf(join(dir, 'base.ohm'));
  const file = join(dir, 'base.yaml');
  const { value, place } = readYaml(file);
  const yaml = value as { ast: Record<string, Template>; checks: unknown; highlight: unknown; format: unknown };
  const format = readFormat(yaml.format, file, namespace['Base']!);
  base = { namespace, ast: yaml.ast, checks: readChecks(yaml.checks, place), highlight: readHighlight(yaml.highlight, place), format };
  return base;
}

let host: { grammar: ohm.Grammar; ast: Record<string, Template> } | undefined;

/** The host grammar (`src/host.ohm`) with the Base mapping. */
export function hostGrammar(): { grammar: ohm.Grammar; ast: Record<string, Template> } {
  if (host) return host;
  const { namespace, ast } = loadBase();
  const grammar = grammarOf(join(ROOT, 'src/host.ohm'), namespace);
  host = {
    grammar,
    ast: {
      ...ast,
      File: '$0',
      Use: { kind: 'use', module: '$1', alias: '$3' },
      Import: { kind: 'import', path: '$1' },
      Block: { kind: 'block', keyword: '$0', name: '$1', body: '$2', doc: '$doc' },
      wholeBlock: { kind: 'block', keyword: '$0', name: '$2', body: '$6', doc: '$doc' },
      body: '$text',
      rest: '$text',
    },
  };
  return host;
}

/**
 * Loads the definition in folder `dir`. Throws DefinitionError when the
 * definition itself is broken.
 */
export function loadDefinition(dir: string): Definition {
  const file = join(dir, 'dsl.yaml');
  const { value: raw, place } = readYaml(file);
  if (typeof raw !== 'object' || raw === null) throw new DefinitionError(`${file}: expected a mapping`);
  const d = raw as Record<string, unknown>;
  for (const key of ['module', 'grammar', 'start']) {
    if (typeof d[key] !== 'string') throw new DefinitionError(`${file}: \`${key}\` must be a string`);
  }
  const known = ['module', 'description', 'grammar', 'start', 'ast', 'checks', 'highlight', 'format'];
  const unknown = Object.keys(d).filter((k) => !known.includes(k));
  if (unknown.length) {
    const [first] = unknown as [string];
    const hint = didYouMean(first, known) || `; it takes ${known.join(', ')}`;
    throw new DefinitionError(`${place([first])}: unknown key \`${first}\`${hint}`);
  }

  const { namespace, ast, checks, highlight, format } = loadBase();
  const grammar = grammarOf(join(dir, d['grammar'] as string), namespace);
  const start = d['start'] as string;
  if (!Object.hasOwn(grammar.rules, start)) {
    const hint = didYouMean(start, Object.keys(grammar.rules));
    throw new DefinitionError(`${place(['start'])}: start rule \`${start}\` is not in grammar ${grammar.name}${hint}`);
  }
  const ownAst = (d['ast'] ?? {}) as Record<string, Template>;
  if (d['highlight'] === undefined) {
    throw new DefinitionError(`${file}: \`highlight\` is missing: say which colour the names of each rule get`);
  }
  const merged = { ...ast, ...ownAst };
  const ownChecks = readChecks(d['checks'], place);
  const syntax = syntaxOf(place(['highlight']), {
    grammar,
    start,
    ast: merged,
    highlight: new Map([...highlight, ...readHighlight(d['highlight'], place)]),
  });
  // `$object` makes objects of any fields, here or for the `{ key: value }` of Base.
  const open = JSON.stringify(ownAst).includes('"$object"') || syntax.rules.has('object');
  const wrong = inconsistencies(grammar, ownAst, merged, ownChecks, open, place);
  if (wrong.length) throw new DefinitionError(wrong.join('\n'));
  return {
    module: d['module'] as string,
    path: dir,
    description: typeof d['description'] === 'string' ? d['description'] : null,
    grammar,
    start,
    ast: merged,
    format: new Map([...format, ...readFormat(d['format'], file, grammar)]),
    checks: [...checks, ...ownChecks],
    syntax,
  };
}

/**
 * Where module `id` lives: `delight/<name>` ships with the toolkit; a path
 * (`./forms`, `/abs/forms`) is a folder relative to the source file.
 */
export function resolveModule(id: string, fromDir: string): string {
  if (id.startsWith('delight/')) return join(BUILTIN_DIR, id.slice('delight/'.length));
  return resolve(fromDir, id);
}

/** Whether `delight/<name>` ships with the toolkit. */
export function isBuiltin(name: string): boolean {
  try {
    readText(join(BUILTIN_DIR, name, 'dsl.yaml'));
    return true;
  } catch {
    return false;
  }
}

const loaded = new Map<string, Definition>();

/** Loads module `id` for a file in `fromDir`, once. */
export function loadModule(id: string, fromDir: string): Definition {
  const dir = resolveModule(id, fromDir);
  let definition = loaded.get(dir);
  if (!definition) {
    definition = loadDefinition(dir);
    loaded.set(dir, definition);
  }
  return definition;
}

function syntaxOf(file: string, source: SyntaxSource): Syntax {
  try {
    return toSyntax(source);
  } catch (e) {
    if (e instanceof DefinitionError) throw new DefinitionError(`${file}: ${e.message}`);
    throw e;
  }
}

function readYaml(file: string): { value: unknown; place: Place } {
  let text: string;
  try {
    text = readText(file);
  } catch {
    throw new DefinitionError(`${file}: cannot read`);
  }
  const lines = new LineCounter();
  const document = parseDocument(text, { lineCounter: lines });
  const [error] = document.errors;
  if (error) throw new DefinitionError(`${file}: ${error.message}`);
  const place: Place = (path) => {
    const node = document.getIn(path, true) as { range?: [number, number, number] } | undefined;
    // What a key holds may start on the next line; the key is where people look.
    const before = node?.range && text.slice(0, node.range[0]).trimEnd();
    return before === undefined ? file : `${file}:${lines.linePos(before.length).line}`;
  };
  return { value: document.toJS(), place };
}

function grammarsOf(file: string, namespace?: ohm.Namespace): ohm.Namespace {
  try {
    return ohm.grammars(readText(file), namespace);
  } catch (e) {
    throw new DefinitionError(`${file}: ${(e as Error).message}`);
  }
}

function grammarOf(file: string, namespace: ohm.Namespace): ohm.Grammar {
  let source = '';
  try {
    source = readText(file);
    return ohm.grammar(source, namespace);
  } catch (e) {
    throw new DefinitionError(`${file}: ${grammarMistake(source) ?? (e as Error).message}`);
  }
}


/** What is wrong with a grammar that Ohm refuses, for mistakes of which it reports only what follows. */
function grammarMistake(source: string): string | null {
  // Comments and strings may have brackets; each letter of them becomes a space.
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*|"(?:\\.|[^"\\\n])*"/g, (text) => text.replace(/[^\n]/g, ' '));
  const head = /^\s*(\w+)\s*(?:<:\s*(\w+)\s*)?\{/.exec(code);
  if (head && head[2] !== 'Base') {
    const [, name, parent] = head;
    return `${parent ? `there is no grammar \`${parent}\` to extend` : 'the grammar must extend Base'}: write \`${name} <: Base {\``;
  }
  const open: number[] = [];
  const line = () => `line ${code.slice(0, open.at(-1)).split('\n').length}: this \`(\` is not closed`;
  // The start of a rule, with its description, ends the one before.
  for (const m of code.matchAll(/^[ \t]*\w+(?:<[^>\n]*>)?\s*(?:\([^)\n]*\))?\s*(?::=|\+=|=)|[()]/gm)) {
    if (m[0] === '(') open.push(m.index);
    else if (m[0] === ')') open.pop();
    else if (open.length) return line();
  }
  return open.length ? line() : null;
}
