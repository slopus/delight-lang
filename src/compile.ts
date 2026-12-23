import { dirname } from 'node:path';

import { BlockChecker, type Symbol, type Usages } from './checks.ts';
import { type Definition, hostGrammar, loadDefinition, resolveModule } from './definition.ts';
import { DefinitionError, type Diagnostic, Lines, type Severity, type Span } from './diagnostics.ts';
import { lower, metaOf } from './lower.ts';

/** The version of the output format in docs/output.md. */
export const FORMAT = 1;

export interface Output {
  delight: number;
  uses: { keyword: string; module: string }[];
  blocks: { keyword: string; module: string; name: string | null; doc: string | null; ast: unknown }[];
  diagnostics: Diagnostic[];
}

export interface CompileOptions {
  /** The source file's path; relative module paths resolve from its folder. */
  file?: string;
  /** Loads a module by id; defaults to `delight/<name>` built-ins and folders. */
  load?: (id: string, fromDir: string) => Definition;
}

const cache = new Map<string, Definition>();

function defaultLoad(id: string, fromDir: string): Definition {
  const dir = resolveModule(id, fromDir);
  let definition = cache.get(dir);
  if (!definition) {
    definition = loadDefinition(dir);
    cache.set(dir, definition);
  }
  return definition;
}

/** Compiles one Delight file: every block becomes AST, and every problem a diagnostic. */
export function compile(src: string, options: CompileOptions = {}): Output {
  const lines = new Lines(src);
  const diagnostics: Diagnostic[] = [];
  const report = (span: Span, code: string, message: string, module: string | null, severity: Severity = 'error') =>
    diagnostics.push({ severity, code, message, module, range: lines.range(span) });
  const output: Output = { delight: FORMAT, uses: [], blocks: [], diagnostics };

  const host = hostGrammar();
  const match = host.grammar.match(src, 'File');
  if (match.failed()) {
    const at = match.getRightmostFailurePosition();
    report({ start: at, end: at }, 'syntax', `expected ${match.getExpectedText()}`, null);
    return output;
  }
  const items = lower(host.grammar, match, host.ast, 0, src).ast as Record<string, unknown>[];

  const fromDir = options.file ? dirname(options.file) : process.cwd();
  const load = options.load ?? defaultLoad;
  const modules = new Map<string, Definition>();
  const usages: Usages = new WeakMap();
  const checkers: { checker: BlockChecker; prefix: string; module: string }[] = [];
  const seenBlocks = new Set<string>();

  for (const item of items) {
    const fields = metaOf(item)!.fields!;
    if (item['kind'] === 'use') {
      const id = item['module'] as string;
      const keyword = (item['alias'] as string | null) ?? id.split('/').pop()!;
      let definition: Definition;
      try {
        definition = load(id, fromDir);
      } catch (e) {
        if (!(e instanceof DefinitionError)) throw e;
        report(fields['module']!, 'unknown-module', `cannot load \`${id}\`: ${e.message}`, null);
        continue;
      }
      if (modules.has(keyword)) {
        report(metaOf(item)!, 'duplicate-use', `\`${keyword}\` is already used`, null);
        continue;
      }
      modules.set(keyword, definition);
      output.uses.push({ keyword, module: definition.module });
      continue;
    }

    const keyword = item['keyword'] as string;
    const name = item['name'] as string | null;
    const definition = modules.get(keyword);
    if (!definition) {
      report(fields['keyword']!, 'unknown-keyword', `\`${keyword}\` is not a module this file uses; add \`use "delight/${keyword}"\``, null);
      continue;
    }
    const prefix = name === null ? keyword : `${keyword}.${name}`;
    if (seenBlocks.has(prefix)) report(metaOf(item)!, 'duplicate-block', `\`${prefix}\` is declared twice`, null);
    seenBlocks.add(prefix);

    const body = fields['body']!;
    const offset = body.start + 1;
    const text = src.slice(offset, body.end - 1);
    const block = { keyword, module: definition.module, name, doc: item['doc'] as string | null, ast: null as unknown };
    output.blocks.push(block);

    const bodyMatch = definition.grammar.match(text, definition.start);
    if (bodyMatch.failed()) {
      const at = offset + bodyMatch.getRightmostFailurePosition();
      report({ start: at, end: at }, 'syntax', `expected ${bodyMatch.getExpectedText()}`, definition.module);
      continue;
    }
    let lowered: ReturnType<typeof lower>;
    try {
      lowered = lower(definition.grammar, bodyMatch, definition.ast, offset, src);
    } catch (e) {
      if (!(e instanceof DefinitionError)) throw e;
      report(metaOf(item)!, 'definition', `${definition.path}: ${e.message}`, definition.module);
      continue;
    }
    block.ast = lowered.ast;
    for (const p of lowered.problems) report(p.span, p.code, p.message, definition.module);

    try {
      const checker = new BlockChecker(lowered.ast, definition.checks, usages);
      checker.local();
      checkers.push({ checker, prefix, module: definition.module });
    } catch (e) {
      if (!(e instanceof DefinitionError)) throw e;
      report(metaOf(item)!, 'definition', `${definition.path}: ${e.message}`, definition.module);
    }
  }

  const globals = new Map<string, Symbol>();
  for (const { checker, prefix } of checkers) {
    for (const symbol of checker.exports) globals.set(`${prefix}.${symbol.name}`, symbol);
  }
  for (const { checker } of checkers) checker.link(globals);
  for (const { checker } of checkers) checker.unusedChecks();
  for (const { checker, module } of checkers) {
    for (const f of checker.found) report(f.span, f.code, f.message, module, f.severity);
  }

  diagnostics.sort(
    (a, b) =>
      a.range.start.line - b.range.start.line ||
      a.range.start.column - b.range.start.column ||
      a.code.localeCompare(b.code),
  );
  return output;
}
