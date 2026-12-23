// Lowers an Ohm parse to AST, following a definition's `ast` mapping. The
// mapping language is described in docs/definitions.md.

import type { Grammar, Node, MatchResult } from 'ohm-js';

import { DefinitionError, type Span } from './diagnostics.ts';

/** Where a value came from: its span and the grammar rule that produced it. */
export interface Origin extends Span {
  rule: string;
}

/** What the toolkit knows about an AST object or array, kept out of the output. */
export interface Meta extends Origin {
  /** Origins of an object's fields. */
  fields?: Record<string, Origin>;
  /** Origins of an array's items. */
  items?: Origin[];
}

const metas = new WeakMap<object, Meta>();

export function metaOf(value: unknown): Meta | undefined {
  return typeof value === 'object' && value !== null ? metas.get(value) : undefined;
}

/** A lowered value with its origin. */
interface Lowered extends Origin {
  v: unknown;
}

export type Template = unknown;

export interface LowerProblem {
  code: string;
  message: string;
  span: Span;
}

/**
 * Lowers `match` to AST. `offset` is where the matched text starts in the
 * whole file and `src` is the whole file, used for doc comments.
 */
export function lower(
  grammar: Grammar,
  match: MatchResult,
  mapping: Record<string, Template>,
  offset: number,
  src: string,
): { ast: unknown; problems: LowerProblem[] } {
  const problems: LowerProblem[] = [];
  const semantics = grammar.createSemantics();
  const origin = (node: Node): Origin => ({
    start: offset + node.source.startIdx,
    end: offset + node.source.endIdx,
    rule: node.ctorName,
  });
  const at = (node: Node, v: unknown): Lowered => ({ ...origin(node), v });
  const kids = (node: Node): Lowered[] => node.children.map((c: Node) => c['lower']() as Lowered);

  semantics.addOperation<Lowered>('lower', {
    _nonterminal(this: Node, ...children: Node[]): Lowered {
      const rule = this.ctorName;
      if (Object.hasOwn(mapping, rule)) {
        const cache: Lowered[] = [];
        const child = (i: number): Lowered => {
          const c = children[i];
          if (!c) {
            throw new DefinitionError(
              `mapping of \`${rule}\` uses $${i}, but it has ${children.length} children`,
            );
          }
          return (cache[i] ??= c['lower']() as Lowered);
        };
        return evaluate(mapping[rule], { node: this, child, origin: origin(this), src, problems });
      }
      if (rule === 'NonemptyListOf') {
        const [first, , rest] = kids(this);
        const restItems = (rest!.v as unknown[]) ?? [];
        const items = [first!, ...restItems.map((v, i) => ({ ...metaOf(rest!.v)!.items![i]!, v }))];
        return array(origin(this), items);
      }
      if (rule === 'EmptyListOf') return array(origin(this), []);
      if (/^[a-z]/.test(rule)) return at(this, this.sourceString);
      const meaningful = children.filter((c) => !c.isTerminal());
      if (meaningful.length === 1) return meaningful[0]!['lower']() as Lowered;
      if (meaningful.length === 0) return at(this, this.sourceString);
      return array(origin(this), meaningful.map((c) => c['lower']() as Lowered));
    },
    _iter(this: Node, ...children: Node[]): Lowered {
      if (this.isOptional()) {
        const only = children[0];
        return only ? (only['lower']() as Lowered) : at(this, null);
      }
      return array(origin(this), children.map((c) => c['lower']() as Lowered));
    },
    _terminal(this: Node): Lowered {
      return at(this, this.sourceString);
    },
  });

  const ast = (semantics(match)['lower']() as Lowered).v;
  return { ast, problems };
}

function array(o: Origin, items: Lowered[]): Lowered {
  const v = items.map((i) => i.v);
  metas.set(v, { ...o, items: items.map(({ start, end, rule }) => ({ start, end, rule })) });
  return { ...o, v };
}

interface Scope {
  node: Node;
  child: (i: number) => Lowered;
  origin: Origin;
  src: string;
  problems: LowerProblem[];
}

/** Every transform, with the keys it takes besides its own. */
export const TRANSFORMS = new Map<string, string[]>([
  ['$string', []],
  ['$number', []],
  ['$bool', []],
  ['$duration', []],
  ['$object', ['key', 'value']],
  ['$or', []],
  ['$filter', ['kind', 'field']],
  ['$single', ['kind', 'field', 'default']],
  ['$literal', []],
  ['$get', ['field']],
  ['$has', []],
  ['$concat', []],
  ['$words', []],
]);

function evaluate(t: Template, s: Scope): Lowered {
  const here = (v: unknown): Lowered => ({ ...s.origin, v });
  if (typeof t === 'string') {
    if (t === '$text') return here(s.node.sourceString);
    if (t === '$doc') return here(doc(s.src, s.origin.start));
    const child = /^\$(\d+)$/.exec(t);
    if (child) return s.child(Number(child[1]));
    if (t.startsWith('$$')) return here(t.slice(1));
    if (t.startsWith('$')) throw new DefinitionError(`unknown template \`${t}\` in \`${s.origin.rule}\``);
    return here(t);
  }
  if (t === null || typeof t !== 'object') return here(t);
  if (Array.isArray(t)) return array(s.origin, t.map((item) => evaluate(item, s)));

  const entries = Object.entries(t as Record<string, Template>);
  const transform = entries.find(([k]) => k.startsWith('$'));
  if (transform) return applyTransform(transform[0], t as Record<string, Template>, s);

  const out: Record<string, unknown> = {};
  const fields: Record<string, Origin> = {};
  for (const [key, value] of entries) {
    const lowered = evaluate(value, s);
    out[key] = lowered.v;
    fields[key] = { start: lowered.start, end: lowered.end, rule: lowered.rule };
  }
  metas.set(out, { ...s.origin, fields });
  return here(out);
}

function applyTransform(name: string, t: Record<string, Template>, s: Scope): Lowered {
  if (!TRANSFORMS.has(name)) {
    throw new DefinitionError(`unknown transform \`${name}\` in \`${s.origin.rule}\``);
  }
  if (name === '$literal') return { ...s.origin, v: t[name] };
  if (name === '$or') {
    const options = t[name];
    if (!Array.isArray(options)) throw new DefinitionError(`\`$or\` takes a list in \`${s.origin.rule}\``);
    let last: Lowered = { ...s.origin, v: null };
    for (const option of options) {
      last = evaluate(option, s);
      if (last.v !== null && last.v !== undefined) return last;
    }
    return last;
  }

  const arg = evaluate(t[name], s);
  const keep = (v: unknown): Lowered => ({ ...arg, v });
  switch (name) {
    case '$string':
      return keep(unescape(String(arg.v)));
    case '$number':
      return keep(Number(arg.v));
    case '$words':
      return keep(words(String(arg.v)));
    case '$bool':
      return keep(arg.v === true || arg.v === 'true');
    case '$concat': {
      const items = asArray(arg.v).flatMap((list, i) => {
        const origins = metaOf(list)?.items ?? [];
        const origin = metaOf(arg.v)?.items?.[i] ?? arg;
        return asArray(list).map((v, j): Lowered => ({ ...(origins[j] ?? origin), v }));
      });
      return array(arg, items);
    }
    case '$has':
      return keep(arg.v !== null && arg.v !== undefined);
    case '$duration':
      return keep(durationMs(String(arg.v)));
    case '$object': {
      const keyField = typeof t['key'] === 'string' ? t['key'] : 'key';
      const valueField = typeof t['value'] === 'string' ? t['value'] : 'value';
      const out: Record<string, unknown> = {};
      const fields: Record<string, Origin> = {};
      for (const entry of asArray(arg.v)) {
        if (typeof entry !== 'object' || entry === null) continue;
        const key = String((entry as Record<string, unknown>)[keyField]);
        const entryMeta = metaOf(entry);
        const keyOrigin = entryMeta?.fields?.[keyField] ?? entryMeta ?? arg;
        if (Object.hasOwn(out, key)) {
          s.problems.push({ code: 'duplicate-key', message: `\`${key}\` is set twice`, span: keyOrigin });
          continue;
        }
        out[key] = (entry as Record<string, unknown>)[valueField];
        fields[key] = entryMeta?.fields?.[valueField] ?? keyOrigin;
      }
      metas.set(out, { ...arg, fields });
      return keep(out);
    }
    case '$get': {
      const field = t['field'];
      if (typeof field !== 'string') throw new DefinitionError(`\`$get\` needs \`field\` in \`${s.origin.rule}\``);
      if (typeof arg.v !== 'object' || arg.v === null || !Object.hasOwn(arg.v, field)) return keep(null);
      const fieldOrigin = metaOf(arg.v)?.fields?.[field] ?? arg;
      return { ...fieldOrigin, v: (arg.v as Record<string, unknown>)[field] };
    }
    case '$filter':
    case '$single': {
      const kind = t['kind'];
      const field = typeof t['field'] === 'string' ? t['field'] : undefined;
      const source = asArray(arg.v);
      const sourceItems = metaOf(arg.v)?.items ?? [];
      const picked: Lowered[] = [];
      source.forEach((item, i) => {
        if ((item as Record<string, unknown> | null)?.['kind'] !== kind) return;
        const itemOrigin = sourceItems[i] ?? arg;
        if (field === undefined) {
          picked.push({ ...itemOrigin, v: item });
        } else {
          const fieldOrigin = metaOf(item)?.fields?.[field] ?? itemOrigin;
          picked.push({ ...fieldOrigin, v: (item as Record<string, unknown>)[field] });
        }
      });
      if (name === '$filter') return array(arg, picked);
      if (picked.length > 1) {
        s.problems.push({
          code: 'duplicate',
          message: `\`${String(kind)}\` is given more than once`,
          span: picked[1]!,
        });
      }
      if (picked[0]) return picked[0];
      return { ...arg, v: Object.hasOwn(t, 'default') ? t['default'] : null };
    }
  }
  throw new DefinitionError(`unknown transform \`${name}\``);
}

function asArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  return v === null || v === undefined ? [] : [v];
}

/** The `///` lines right before `offset`, without the slashes, or null. */
function doc(src: string, offset: number): string | null {
  const lineStart = src.lastIndexOf('\n', offset - 1) + 1;
  if (src.slice(lineStart, offset).trim() !== '') return null;
  const lines: string[] = [];
  let end = lineStart - 1;
  while (end >= 0) {
    const start = src.lastIndexOf('\n', end - 1) + 1;
    const line = src.slice(start, end).trim();
    if (!line.startsWith('///')) break;
    lines.unshift(line.slice(3).replace(/^ /, '').trimEnd());
    end = start - 1;
  }
  return lines.length ? lines.join('\n') : null;
}

function unescape(quoted: string): string {
  const inner = quoted.startsWith('"') && quoted.endsWith('"') ? quoted.slice(1, -1) : quoted;
  return inner.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
}

/** A name as people read it: `addItem` is "Add item". */
function words(name: string): string {
  const text = name.replace(/_+/g, ' ').replace(/([a-z0-9])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`).trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function durationMs(text: string): number {
  const m = /^(\d+(?:\.\d+)?)(?:(ms|s|m|h|d)|\s+(millisecond|second|minute|hour|day)s?)$/.exec(text);
  if (!m) return Number.NaN;
  const unit = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[(m[2] ?? (m[3] === 'millisecond' ? 'ms' : m[3]![0])) as 'ms'];
  return Math.round(Number(m[1]) * unit);
}
