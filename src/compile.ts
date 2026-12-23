import { readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import { BlockChecker, type Check, findCycles, isDotted, type Shared, type Symbol, type Usages } from './checks.ts';
import { type Definition, hostGrammar, isBuiltin, loadModule, resolveModule } from './definition.ts';
import { DefinitionError, type Diagnostic, didYouMean, Lines, type Severity, type Span } from './diagnostics.ts';
import { lower, metaOf } from './lower.ts';

/** The version of the output format in docs/output.md. */
export const FORMAT = 2;

export interface Block {
  keyword: string;
  module: string;
  name: string | null;
  /** The file it is in, as in `Output.files`. */
  file: string | null;
  doc: string | null;
  ast: unknown;
}

export interface SourceFile {
  /** Relative to the compiled file's folder, with `/`; null for source without a file. */
  file: string | null;
  uses: { keyword: string; module: string }[];
  /** The files it imports, named as in `file`. */
  imports: string[];
}

export interface Output {
  delight: number;
  /** Every file, imported ones before those that import them; the compiled file is last. */
  files: SourceFile[];
  /** The blocks of every file, in the order of `files`. */
  blocks: Block[];
  diagnostics: Diagnostic[];
}

export interface CompileOptions {
  /** The source file's path; relative module and import paths resolve from its folder. */
  file?: string;
  /** Loads a module by id; defaults to `delight/<name>` built-ins and folders. */
  load?: (id: string, fromDir: string) => Definition;
  /** Reads an imported file by absolute path; throws when it cannot. */
  read?: (path: string) => string;
}

type Report = (span: Span, code: string, message: string, module: string | null, severity?: Severity) => void;

/** One file being compiled. */
interface Unit {
  source: SourceFile;
  blocks: Block[];
  report: Report;
  diagnostics: Diagnostic[];
  imports: Unit[];
  checkers: { checker: BlockChecker; prefix: string; module: string; checks: Check[] }[];
  /** Whether part of it could not be read, so that nobody knows what it declares and uses. */
  unread: boolean;
  /** Its blocks that could not be read. */
  unreadBlocks: { prefix: string; module: string }[];
  /** Every block's name and place. */
  names: { prefix: string; span: Span }[];
}

/** Compiles a Delight file and what it imports: every block becomes AST, and every problem a diagnostic. */
export function compile(src: string, options: CompileOptions = {}): Output {
  const program = new Program(options);
  program.file(src, options.file === undefined ? null : resolve(options.file));
  return program.finish();
}

/** Compiles several files as one, each file once; names in the output are relative to `dir`. */
export function compileFiles(paths: string[], dir: string = process.cwd()): Output {
  const program = new Program({ file: join(resolve(dir), 'all') });
  for (const path of paths) program.root(resolve(path));
  return program.finish();
}

class Program {
  private readonly load: (id: string, fromDir: string) => Definition;
  private readonly read: (path: string) => string;
  private readonly rootDir: string;
  /** Files by absolute path; one being compiled is here already, so imports may be circular. */
  private readonly units = new Map<string, Unit>();
  private readonly order: Unit[] = [];
  private readonly usages: Usages = new WeakMap();

  constructor(options: CompileOptions) {
    this.load = options.load ?? loadModule;
    this.read = options.read ?? ((path) => readFileSync(path, 'utf8'));
    this.rootDir = options.file === undefined ? process.cwd() : dirname(resolve(options.file));
  }

  root(path: string): void {
    if (!this.units.has(path)) this.file(this.read(path), path);
  }

  file(src: string, path: string | null): Unit {
    const name = path === null ? null : relative(this.rootDir, path).split(sep).join('/') || basename(path);
    const lines = new Lines(src);
    const diagnostics: Diagnostic[] = [];
    const report: Report = (span, code, message, module, severity = 'error') =>
      diagnostics.push({ severity, code, message, module, file: name, range: lines.range(span) });
    const source: SourceFile = { file: name, uses: [], imports: [] };
    const unit: Unit = { source, blocks: [], report, diagnostics, imports: [], checkers: [], unread: false, unreadBlocks: [], names: [] };
    if (path !== null) this.units.set(path, unit);
    this.parse(src, path === null ? this.rootDir : dirname(path), unit);
    this.order.push(unit);
    return unit;
  }

  private parse(src: string, dir: string, unit: Unit): void {
    const { report, source } = unit;
    const host = hostGrammar();
    const match = host.grammar.match(src, 'File');
    if (match.failed()) {
      const at = match.getRightmostFailurePosition();
      report({ start: at, end: at }, 'syntax', `expected ${match.getExpectedText()}`, null);
      unit.unread = true;
      return;
    }
    const items = lower(host.grammar, match, host.ast, 0, src).ast as Record<string, unknown>[];
    const modules = new Map<string, Definition>();
    /** Keywords whose `use` line is what is wrong. */
    const failed = new Set<string>();
    for (const item of items) {
      const fields = metaOf(item)!.fields!;
      if (item['kind'] === 'import') {
        this.import(item['path'] as string, dir, fields['path']!, unit);
        continue;
      }
      if (item['kind'] === 'use') {
        const id = item['module'] as string;
        const keyword = (item['alias'] as string | null) ?? id.split('/').pop()!;
        let definition: Definition;
        try {
          definition = this.load(id, dir);
        } catch (e) {
          if (!(e instanceof DefinitionError)) throw e;
          const reason = this.relative(e.message, resolveModule(id, dir));
          report(fields['module']!, 'unknown-module', `cannot load \`${id}\`: ${reason}`, null);
          failed.add(keyword);
          unit.unread = true;
          continue;
        }
        if (modules.has(keyword)) {
          report(metaOf(item)!, 'duplicate-use', `\`${keyword}\` is already used`, null);
          continue;
        }
        modules.set(keyword, definition);
        source.uses.push({ keyword, module: definition.module });
        continue;
      }
      this.block(item, src, modules, failed, unit);
    }
  }

  private import(id: string, dir: string, span: Span, unit: Unit): void {
    const path = resolve(dir, id);
    let imported = this.units.get(path);
    if (!imported) {
      let text: string;
      try {
        text = this.read(path);
      } catch {
        unit.report(span, 'unknown-import', `cannot read \`${id}\``, null);
        unit.unread = true;
        return;
      }
      imported = this.file(text, path);
    }
    if (unit.imports.includes(imported)) {
      unit.report(span, 'duplicate-import', `\`${id}\` is already imported`, null);
      return;
    }
    unit.imports.push(imported);
    unit.source.imports.push(imported.source.file!);
  }

  /** A message about the definition in `folder`, with paths from the compiled file's folder. */
  private relative(message: string, folder: string): string {
    const path = relative(this.rootDir, folder).split(sep).join('/');
    return message.replaceAll(folder + sep, path === '' ? '' : `${path}/`).replaceAll(folder, path || '.');
  }

  private block(
    item: Record<string, unknown>,
    src: string,
    modules: Map<string, Definition>,
    failed: Set<string>,
    unit: Unit,
  ): void {
    const { report } = unit;
    const meta = metaOf(item)!;
    const fields = meta.fields!;
    const keyword = item['keyword'] as string;
    const name = item['name'] as string | null;
    const definition = modules.get(keyword);
    if (!definition) {
      unit.unread = true;
      // The `use` line has been reported.
      if (failed.has(keyword) || didYouMean(keyword, failed)) return;
      const hint = didYouMean(keyword, modules.keys()) || (isBuiltin(keyword) ? `; add \`use "delight/${keyword}"\`` : '; add a `use` line for it');
      report(fields['keyword']!, 'unknown-keyword', `\`${keyword}\` is not a module this file uses${hint}`, null);
      return;
    }
    const prefix = name === null ? keyword : `${keyword}.${name}`;
    unit.names.push({ prefix, span: meta });

    const body = fields['body']!;
    const braces = src[body.start] === '{';
    const offset = braces ? body.start + 1 : body.start;
    const block: Block = {
      keyword,
      module: definition.module,
      name,
      file: unit.source.file,
      doc: item['doc'] as string | null,
      ast: null,
    };
    unit.blocks.push(block);

    const match = definition.grammar.match(src.slice(offset, braces ? body.end - 1 : body.end), definition.start);
    if (match.failed()) {
      const at = offset + match.getRightmostFailurePosition();
      report({ start: at, end: at }, 'syntax', `expected ${match.getExpectedText()}`, definition.module);
      unit.unreadBlocks.push({ prefix, module: definition.module });
      return;
    }
    try {
      const lowered = lower(definition.grammar, match, definition.ast, offset, src);
      block.ast = lowered.ast;
      for (const p of lowered.problems) report(p.span, p.code, p.message, definition.module);
      const checker = new BlockChecker(lowered.ast, definition.checks, this.usages);
      checker.local();
      unit.checkers.push({ checker, prefix, module: definition.module, checks: definition.checks });
    } catch (e) {
      if (!(e instanceof DefinitionError)) throw e;
      report(meta, 'definition', this.relative(`${definition.path}: ${e.message}`, definition.path), definition.module);
      unit.unreadBlocks.push({ prefix, module: definition.module });
    }
  }

  /** Two blocks of one name clash where some file reaches both. */
  private duplicateBlocks(): void {
    const reported = new Set<Span>();
    for (const root of this.order) {
      const reached = reachable(root);
      const seen = new Set<string>();
      for (const unit of this.order) {
        if (!reached.has(unit)) continue;
        for (const { prefix, span } of unit.names) {
          if (seen.has(prefix) && !reported.has(span)) {
            reported.add(span);
            unit.report(span, 'duplicate-block', `\`${prefix}\` is declared twice`, null);
          }
          seen.add(prefix);
        }
      }
    }
  }

  /** Two blocks of one module that some file reaches both share a name. */
  private duplicateShared(): void {
    const reported = new Set<Shared>();
    for (const root of this.order) {
      const reached = reachable(root);
      const seen = new Set<string>();
      for (const unit of this.order) {
        if (!reached.has(unit)) continue;
        for (const { checker, module } of unit.checkers) {
          for (const shared of checker.shared) {
            const key = JSON.stringify([module, shared.namespace, shared.symbol.name]);
            if (seen.has(key) && !reported.has(shared)) {
              reported.add(shared);
              checker.clash(shared);
            }
            seen.add(key);
          }
        }
      }
    }
  }

  /** Links every file's names against the files it reaches, then collects the output. */
  finish(): Output {
    this.duplicateBlocks();
    this.duplicateShared();
    const exports = new Map<Unit, [string, Symbol][]>();
    for (const unit of this.order) {
      exports.set(
        unit,
        unit.checkers.flatMap(({ checker, prefix }) =>
          checker.exports.map((symbol): [string, Symbol] => [`${prefix}.${symbol.name}`, symbol]),
        ),
      );
    }
    for (const unit of this.order) {
      const visible = new Map([...reachable(unit)].flatMap((u) => exports.get(u) ?? []));
      const shared = new Map<string, Map<string, Symbol[]>>();
      for (const { checker, module } of [...reachable(unit)].flatMap((u) => u.checkers)) {
        const names = shared.get(module) ?? new Map<string, Symbol[]>();
        shared.set(module, names);
        for (const { symbol } of checker.shared) names.set(symbol.name, [...(names.get(symbol.name) ?? []), symbol]);
      }
      const near = [...reachable(unit)];
      const unread = near.some((u) => u.unread);
      const blocks = near.flatMap((u) => u.unreadBlocks);
      for (const { checker, module, checks } of unit.checkers) {
        const shares = checks.some((c) => 'unique' in c && c.export === 'shared');
        const lost = (name: string) =>
          isDotted(name)
            ? unread || blocks.some((b) => name.startsWith(`${b.prefix}.`))
            : shares && (unread || blocks.some((b) => b.module === module));
        checker.link(visible, shared.get(module)!, lost);
      }
    }
    // What could not be read may use anything it reaches.
    const maybeUsed = new Set(this.order.filter((u) => u.unread || u.unreadBlocks.length).flatMap((u) => [...reachable(u)]));
    for (const unit of this.order) {
      if (!maybeUsed.has(unit)) for (const { checker } of unit.checkers) checker.unusedChecks();
    }
    const modules = Map.groupBy(this.order.flatMap((u) => u.checkers), (c) => c.module);
    for (const blocks of modules.values()) findCycles(blocks.map((b) => b.checker), blocks[0]!.checks);
    for (const unit of this.order) {
      for (const { checker, module } of unit.checkers) {
        for (const f of checker.found) unit.report(f.span, f.code, f.message, module, f.severity);
      }
      unit.diagnostics.sort(
        (a, b) =>
          a.range.start.line - b.range.start.line ||
          a.range.start.column - b.range.start.column ||
          a.code.localeCompare(b.code),
      );
    }
    return {
      delight: FORMAT,
      files: this.order.map((u) => u.source),
      blocks: this.order.flatMap((u) => u.blocks),
      diagnostics: this.order.flatMap((u) => u.diagnostics),
    };
  }
}

/** The file itself and every file it imports, directly or through another. */
function reachable(unit: Unit): Set<Unit> {
  const seen = new Set<Unit>([unit]);
  for (const u of seen) for (const i of u.imports) seen.add(i);
  return seen;
}
