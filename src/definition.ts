// Loads DSL definitions: a folder with `dsl.yaml`, an Ohm grammar extending
// Base, an AST mapping and checks. See docs/definitions.md.

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import * as ohm from 'ohm-js';
import { parse as parseYaml } from 'yaml';

import type { Check } from './checks.ts';
import { DefinitionError } from './diagnostics.ts';
import type { Template } from './lower.ts';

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
}

/** The folder holding the definitions that ship with the toolkit. */
export const BUILTIN_DIR = resolve(import.meta.dirname, '../dsl');

let base: { namespace: ohm.Namespace; ast: Record<string, Template> } | undefined;

function loadBase() {
  if (base) return base;
  const dir = join(BUILTIN_DIR, 'base');
  const namespace = grammarsOf(join(dir, 'base.ohm'));
  const yaml = readYaml(join(dir, 'base.yaml')) as { ast?: Record<string, Template> };
  base = { namespace, ast: yaml.ast ?? {} };
  return base;
}

/** The host grammar (`src/host.ohm`) with the Base mapping. */
export function hostGrammar(): { grammar: ohm.Grammar; ast: Record<string, Template> } {
  const { namespace, ast } = loadBase();
  const grammar = grammarOf(join(import.meta.dirname, 'host.ohm'), namespace);
  return {
    grammar,
    ast: {
      ...ast,
      File: '$0',
      Use: { kind: 'use', module: '$1', alias: '$3' },
      Block: { kind: 'block', keyword: '$0', name: '$1', body: '$2', doc: '$doc' },
      body: '$text',
    },
  };
}

/**
 * Loads the definition in folder `dir`. Throws DefinitionError when the
 * definition itself is broken.
 */
export function loadDefinition(dir: string): Definition {
  const file = join(dir, 'dsl.yaml');
  const raw = readYaml(file);
  if (typeof raw !== 'object' || raw === null) throw new DefinitionError(`${file}: expected a mapping`);
  const d = raw as Record<string, unknown>;
  for (const key of ['module', 'grammar', 'start']) {
    if (typeof d[key] !== 'string') throw new DefinitionError(`${file}: \`${key}\` must be a string`);
  }
  const known = ['module', 'description', 'grammar', 'start', 'ast', 'checks'];
  const unknown = Object.keys(d).filter((k) => !known.includes(k));
  if (unknown.length) throw new DefinitionError(`${file}: unknown keys ${unknown.join(', ')}`);

  const { namespace, ast } = loadBase();
  const grammar = grammarOf(join(dir, d['grammar'] as string), namespace);
  const start = d['start'] as string;
  if (!Object.hasOwn(grammar.rules, start)) {
    throw new DefinitionError(`${file}: start rule \`${start}\` is not in grammar ${grammar.name}`);
  }
  const ownAst = (d['ast'] ?? {}) as Record<string, Template>;
  for (const rule of Object.keys(ownAst)) {
    const ruleName = rule.split('_')[0]!;
    if (!Object.hasOwn(grammar.rules, ruleName)) {
      throw new DefinitionError(`${file}: \`ast\` maps \`${rule}\`, which grammar ${grammar.name} has no rule for`);
    }
  }
  if (d['checks'] !== undefined && !Array.isArray(d['checks'])) {
    throw new DefinitionError(`${file}: \`checks\` must be a list`);
  }
  return {
    module: d['module'] as string,
    path: dir,
    description: typeof d['description'] === 'string' ? d['description'] : null,
    grammar,
    start,
    ast: { ...ast, ...ownAst },
    checks: (d['checks'] ?? []) as Check[],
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

function readYaml(file: string): unknown {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new DefinitionError(`${file}: cannot read`);
  }
  try {
    return parseYaml(text);
  } catch (e) {
    throw new DefinitionError(`${file}: ${(e as Error).message}`);
  }
}

function grammarsOf(file: string, namespace?: ohm.Namespace): ohm.Namespace {
  try {
    return ohm.grammars(readFileSync(file, 'utf8'), namespace);
  } catch (e) {
    throw new DefinitionError(`${file}: ${(e as Error).message}`);
  }
}

function grammarOf(file: string, namespace: ohm.Namespace): ohm.Grammar {
  try {
    return ohm.grammar(readFileSync(file, 'utf8'), namespace);
  } catch (e) {
    throw new DefinitionError(`${file}: ${(e as Error).message}`);
  }
}

