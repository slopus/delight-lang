// Runs a definition's declarative `checks` over one block's AST. The check
// language is described in docs/definitions.md.

import type { Place } from './consistency.ts';
import { DefinitionError, didYouMean, type Severity, type Span } from './diagnostics.ts';
import { metaOf, type Origin } from './lower.ts';

type Obj = Record<string, unknown>;

export interface Condition {
  field?: string;
  exists?: boolean;
  /** Whether the value is missing or null; unlike `exists`, `[]` is a value. */
  missing?: boolean;
  equals?: unknown;
  in?: unknown[];
  matches?: string;
  min?: number;
  max?: number;
  rule?: string | string[];
  all?: Condition[];
  any?: Condition[];
  not?: Condition;
}

interface Common {
  on?: string | string[];
  /** Only nodes inside a node of one of these kinds. */
  within?: string | string[];
  when?: Condition;
  unless?: Condition;
  severity?: Severity;
  code?: string;
  message?: string;
}

export interface UniqueCheck extends Common {
  /** The path of the name, or several paths that are a name together. */
  unique: string | string[];
  namespace?: string;
  declare?: string;
  /** Whether other blocks see it: by its dotted name, by its bare name too (`shared`), or not. */
  export?: boolean | 'shared';
}

export interface RefCheck extends Common {
  ref: string;
  to: string | string[];
  builtins?: Record<string, number>;
  /** Look the name up in what field `name` of the nearest `of` node, this one included, resolves to: a symbol of kind `to`. */
  scope?: { of: string | string[]; name: string; to: string };
  arguments?: {
    ref: string;
    decl: string;
    /** Names that may be given but need not be (`compare: names`). */
    optional?: string;
    /** Fields of the declaration that are arguments themselves when set, such as `body`; one whose
     * type is nullable may be left out. */
    fields?: string[];
    /** A field of the reference that, when true, lets it leave arguments out. */
    partial?: string;
    compare?: 'names' | 'count';
    message?: string;
    code?: string;
  };
  /** The declaration must come first in its block, and must not sit in one of `branches` that the name is outside of. */
  after?: { branches?: string[]; early?: string; skipped?: string };
  target?: (Common & { when: Condition })[];
  compare?: Comparison[];
}

/** Compares a value where the reference stands with one of what it resolved to. */
interface Comparison extends Pick<Common, 'when' | 'unless' | 'severity' | 'code' | 'message'> {
  /** Take `ref` from the nearest node of these kinds around the reference, which counts too. */
  of?: string | string[];
  ref: string;
  is: 'at least' | 'at most' | 'one of';
  decl: string;
}

export interface SameCheck extends Common {
  same: { left: Side; right: Side; missing?: string; extra?: string };
}

interface Side {
  field: string;
  regex?: string;
}

export interface UnusedCheck extends Common {
  unused: string;
  by: { on: string | string[]; within?: string | string[] };
}

export interface CycleCheck extends Common {
  cycle: string;
  by: { on: string | string[]; within?: string | string[] };
}

export interface AssertCheck extends Common {
  assert: Condition;
  at?: string;
}

export type Check = UniqueCheck | RefCheck | SameCheck | UnusedCheck | CycleCheck | AssertCheck;

export interface Found {
  span: Span;
  code: string;
  message: string;
  severity: Severity;
}

export interface Symbol {
  name: string;
  kind: string;
  node: Obj;
  owner: BlockChecker;
}

interface Usage {
  ref: Obj;
  ancestors: Obj[];
  /** The name that refers to it, and who reports what is wrong with that. */
  span: Span;
  owner: BlockChecker;
}

/** Resolutions across the whole file: who uses each declaration. */
export type Usages = WeakMap<Obj, Usage[]>;

interface Pending {
  check: RefCheck;
  name: string;
  node: Obj;
  ancestors: Obj[];
  span: Span;
  /** What an undotted name is here, when that is not of an expected kind. */
  local: Symbol | null;
}

/** A symbol other blocks see by its bare name. */
export interface Shared {
  symbol: Symbol;
  namespace: string;
  check: UniqueCheck;
  span: Span;
}

const COMMON = ['on', 'within', 'when', 'unless', 'severity', 'code', 'message'];
/** The keys of each check, by the one that names it, besides the common ones. */
const KEYS: Record<string, string[]> = {
  unique: ['namespace', 'declare', 'export'],
  ref: ['to', 'builtins', 'arguments', 'scope', 'after', 'target', 'compare'],
  same: [],
  unused: ['by'],
  cycle: ['by'],
  assert: ['at'],
};
const REQUIRED: Record<string, string[]> = { unique: [], ref: ['to'], same: [], unused: ['by'], cycle: ['by'], assert: [] };
const CONDITION = ['field', 'exists', 'missing', 'equals', 'in', 'matches', 'min', 'max', 'rule', 'all', 'any', 'not'];

/** A definition's `checks`, or a DefinitionError when one is not what docs/definitions.md describes. */
export function readChecks(raw: unknown, place: Place): Check[] {
  const fail = (where: string, what: string): never => {
    const at = /^checks\[(\d+)\]/.exec(where);
    throw new DefinitionError(`${place(at ? ['checks', Number(at[1])] : ['checks'])}: ${where}: ${what}`);
  };
  const object = (value: unknown, where: string, known: string[]): Obj => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(where, 'expected a mapping');
    const unknown = Object.keys(value).filter((k) => !known.includes(k));
    if (unknown.length) fail(where, `unknown keys ${unknown.join(', ')}; it takes ${known.join(', ')}`);
    return value as Obj;
  };
  const list = (value: unknown, where: string): unknown[] => (Array.isArray(value) ? value : fail(where, 'expected a list'));
  const condition = (value: unknown, where: string): void => {
    const c = object(value, where, CONDITION);
    if (!Object.keys(c).length) fail(where, 'expected a condition');
    if (c['not'] !== undefined) condition(c['not'], `${where}.not`);
    for (const key of ['all', 'any']) {
      if (c[key] !== undefined) list(c[key], `${where}.${key}`).forEach((x, i) => condition(x, `${where}.${key}[${i}]`));
    }
  };
  const common = (c: Obj, where: string): void => {
    for (const key of ['when', 'unless']) if (c[key] !== undefined) condition(c[key], `${where}.${key}`);
    if (c['severity'] !== undefined && c['severity'] !== 'error' && c['severity'] !== 'warning') {
      fail(where, '`severity` is `error` or `warning`');
    }
  };

  if (raw === undefined || raw === null) return [];
  list(raw, '`checks`').forEach((value, i) => {
    const where = `checks[${i}]`;
    const kinds = Object.keys(KEYS);
    const named = kinds.filter((k) => typeof value === 'object' && value !== null && k in value);
    if (named.length !== 1) {
      const given = typeof value === 'object' && value !== null ? Object.keys(value) : [];
      const near = given.map((k) => didYouMean(k, kinds)).find((x) => x !== '');
      fail(where, `expected one of ${kinds.join(', ')}${given.length ? `, not ${given.join(', ')}` : ''}${near ?? ''}`);
    }
    const kind = named[0]!;
    const check = object(value, `${where} (${kind})`, [kind, ...KEYS[kind]!, ...COMMON]);
    common(check, where);
    for (const key of REQUIRED[kind]!) if (check[key] === undefined) fail(`${where} (${kind})`, `\`${key}\` is missing`);
    if (kind === 'unique' && ![check['unique']].flat().every((p) => typeof p === 'string')) fail(where, '`unique` is a path or a list of paths');
    if (kind === 'assert') condition(check['assert'], `${where}.assert`);
    if (kind === 'unique' && check['export'] !== undefined && ![true, false, 'shared'].includes(check['export'] as boolean)) {
      fail(where, '`export` is `true`, `false` or `shared`');
    }
    if (check['scope'] !== undefined) {
      const scope = object(check['scope'], `${where}.scope`, ['of', 'name', 'to']);
      for (const key of ['of', 'name', 'to']) if (scope[key] === undefined) fail(`${where}.scope`, `\`${key}\` is missing`);
    }
    if (check['after'] !== undefined) {
      const after = object(check['after'], `${where}.after`, ['branches', 'early', 'skipped']);
      if (after['branches'] !== undefined) list(after['branches'], `${where}.after.branches`);
    }
    if (kind === 'unused' || kind === 'cycle') object(check['by'], `${where}.by`, ['on', 'within']);
    if (kind === 'same') {
      const same = object(check['same'], `${where}.same`, ['left', 'right', 'missing', 'extra']);
      for (const side of ['left', 'right']) object(same[side], `${where}.same.${side}`, ['field', 'regex']);
    }
    if (check['arguments'] !== undefined) {
      object(check['arguments'], `${where}.arguments`, [
        'ref', 'decl', 'optional', 'fields', 'partial', 'compare', 'message', 'code',
      ]);
    }
    if (check['compare'] !== undefined) {
      list(check['compare'], `${where}.compare`).forEach((c, j) => {
        const at = `${where}.compare[${j}]`;
        const compare = object(c, at, ['of', 'ref', 'is', 'decl', 'when', 'unless', 'severity', 'code', 'message']);
        for (const key of ['ref', 'is', 'decl']) if (compare[key] === undefined) fail(at, `\`${key}\` is missing`);
        if (!['at least', 'at most', 'one of'].includes(compare['is'] as string)) {
          fail(at, '`is` is `at least`, `at most` or `one of`');
        }
        common(compare, at);
      });
    }
    if (check['target'] !== undefined) {
      list(check['target'], `${where}.target`).forEach((t, j) => {
        const at = `${where}.target[${j}]`;
        const target = object(t, at, COMMON);
        if (target['when'] === undefined) fail(at, '`when` is missing');
        common(target, at);
      });
    }
  });
  return raw as Check[];
}

const BLOCK = {};

export class BlockChecker {
  readonly found: Found[] = [];
  /** Names this block declares at its top level, for other blocks. */
  readonly exports: Symbol[] = [];
  readonly shared: Shared[] = [];
  private readonly nodes: { node: Obj; ancestors: Obj[] }[] = [];
  private readonly ancestorsOf = new WeakMap<Obj, Obj[]>();
  /** What each enclosing node, or the block, declares, by name. */
  private readonly scopes = new Map<object, Map<string, Symbol[]>>();
  private readonly pending: Pending[] = [];
  private readonly checks: Check[];
  private readonly usages: Usages;
  private readonly root: unknown;

  constructor(ast: unknown, checks: Check[], usages: Usages) {
    this.root = ast;
    this.checks = checks;
    this.usages = usages;
    this.walk(ast, []);
  }

  /** Runs every check that needs only this block; refs into other blocks wait for `link`. */
  local(): void {
    this.uniques();
    for (const check of this.checks) {
      if ('ref' in check) this.refs(check);
      else if ('same' in check) this.same(check);
      else if ('assert' in check) this.assertion(check);
    }
  }

  /**
   * Resolves names this block does not declare: dotted ones against every block's exports, and
   * others against the names blocks of this module share. What `lost` says may be declared in
   * something that could not be read is not reported.
   */
  link(globals: Map<string, Symbol>, shared: Map<string, Symbol[]>, lost: (name: string) => boolean): void {
    for (const p of this.pending) {
      const { scope } = p.check;
      const to = list(p.check.to);
      const dotted = isDotted(p.name) ? globals.get(p.name) : undefined;
      if (scope && !dotted) {
        const from = [p.node, ...p.ancestors].find((a) => list(scope.of).includes(String(a['kind'])));
        const name = from && get(from, scope.name)[0]?.v;
        if (typeof name !== 'string') {
          this.resolved(p, null);
          continue;
        }
        const owner = [...(this.scopes.get(BLOCK)?.get(name) ?? []), ...(shared.get(name) ?? [])].find((s) => s.kind === scope.to);
        // Without an owner, the name of the owner is what is wrong.
        if (!owner) continue;
        const inside = owner.owner.scopes.get(owner.node);
        this.resolved(p, inside?.get(p.name)?.[0] ?? null, [...(inside?.values() ?? [])].flat());
        continue;
      }
      const found = [...(dotted ? [dotted] : []), ...(shared.get(p.name) ?? [])];
      const symbol = found.find((s) => to.includes(s.kind)) ?? p.local ?? found[0] ?? null;
      if (!symbol && lost(p.name)) continue;
      const near = symbol
        ? []
        : isDotted(p.name)
          ? [...globals].map(([name, s]) => ({ ...s, name }))
          : [...[...p.ancestors, BLOCK].flatMap((o) => [...(this.scopes.get(o)?.values() ?? [])].flat()), ...[...shared.values()].flat()];
      this.resolved(p, symbol, near);
    }
  }

  /** Reports a shared name that another block has too. */
  clash({ check, span, symbol }: Shared): void {
    const { name, node } = symbol;
    this.report(check, span, 'duplicate', `\`${name}\` is declared twice`, node, { value: name });
  }

  /** Runs `unused` checks; call after every block linked. */
  unusedChecks(): void {
    for (const check of this.checks) {
      if (!('unused' in check)) continue;
      for (const { node } of this.select(check)) {
        if (this.usesOf(node, check.by).length) continue;
        const [value] = get(node, check.unused);
        const name = String(value?.v);
        this.report(check, value?.origin ?? spanOf(node), 'unused', `\`${name}\` is never used`, node, { value: name });
      }
    }
  }

  /** The nodes the check numbered `index` selects, each with what refers to it. */
  cycleNodes(index: number): { node: Obj; uses: Usage[] }[] {
    const check = this.checks[index] as CycleCheck;
    return this.select(check).map(({ node }) => ({ node, uses: this.usesOf(node, check.by) }));
  }

  /** Reports the reference that closes a circle, in the block that has it. */
  circle(index: number, node: Obj, span: Span, names: string[]): void {
    const check = this.checks[index]!;
    this.report(check, span, 'cycle', `\`${names.join('` -> `')}\` is a circle`, node, { value: names[0]!, circle: names.join(' -> ') });
  }

  private usesOf(node: Obj, by: { on: string | string[]; within?: string | string[] }): Usage[] {
    const within = by.within === undefined ? null : list(by.within);
    return (this.usages.get(node) ?? []).filter(
      (u) => list(by.on).includes(String(u.ref['kind'])) && (!within || u.ancestors.some((a) => within.includes(String(a['kind'])))),
    );
  }

  private walk(value: unknown, ancestors: Obj[]): void {
    if (Array.isArray(value)) {
      for (const item of value) this.walk(item, ancestors);
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const obj = value as Obj;
    let inner = ancestors;
    if (typeof obj['kind'] === 'string') {
      this.nodes.push({ node: obj, ancestors });
      this.ancestorsOf.set(obj, ancestors);
      inner = [obj, ...ancestors];
    }
    for (const v of Object.values(obj)) this.walk(v, inner);
  }

  private select(check: Common): { node: Obj; ancestors: Obj[] }[] {
    const kinds = check.on === undefined ? null : list(check.on);
    const within = check.within === undefined ? null : list(check.within);
    return this.nodes.filter(
      ({ node, ancestors }) =>
        (!kinds || kinds.includes(String(node['kind']))) &&
        (!within || ancestors.some((a) => within.includes(String(a['kind'])))) &&
        (!check.when || test(node, check.when)) &&
        (!check.unless || !test(node, check.unless)),
    );
  }

  /**
   * Runs every `unique` check. Checks sharing a namespace share their names,
   * and names are taken in source order, so the later one is the duplicate.
   */
  private uniques(): void {
    const candidates: { check: UniqueCheck; namespace: string; node: Obj; owner: object; v: string; origin: Origin }[] = [];
    this.checks.forEach((check, index) => {
      if (!('unique' in check)) return;
      const namespace = check.namespace ?? `#${index}`;
      const within = check.within === undefined ? null : list(check.within);
      for (const { node, ancestors } of this.select(check)) {
        const holder = within ? ancestors.find((a) => within.includes(String(a['kind']))) : BLOCK;
        if (!holder) continue;
        // What the whole block's own node holds is at the top of the block.
        const owner = holder === this.root ? BLOCK : holder;
        for (const { v, origin } of names(node, check.unique)) {
          if (typeof v === 'string' || typeof v === 'number') {
            candidates.push({ check, namespace, node, owner, v: String(v), origin });
          }
        }
      }
    });
    candidates.sort((a, b) => a.origin.start - b.origin.start);

    const seen = new Map<string, Map<object, Set<string>>>();
    for (const { check, namespace, node, owner, v, origin } of candidates) {
      const owners = seen.get(namespace) ?? new Map<object, Set<string>>();
      seen.set(namespace, owners);
      const names = owners.get(owner) ?? new Set<string>();
      owners.set(owner, names);
      if (names.has(v)) {
        this.report(check, origin, 'duplicate', `\`${v}\` is declared twice`, node, { value: v });
        continue;
      }
      names.add(v);
      if (check.declare === undefined) continue;
      const symbol: Symbol = { name: v, kind: check.declare, node, owner: this };
      const scope = this.scopes.get(owner) ?? new Map<string, Symbol[]>();
      this.scopes.set(owner, scope);
      scope.set(v, [...(scope.get(v) ?? []), symbol]);
      if (owner !== BLOCK || check.export === false) continue;
      this.exports.push(symbol);
      if (check.export === 'shared') this.shared.push({ symbol, namespace, check, span: origin });
    }
  }

  private refs(check: RefCheck): void {
    for (const { node, ancestors } of this.select(check)) {
      for (const { v: value, origin } of get(node, check.ref)) {
        if (typeof value !== 'string' && typeof value !== 'number') continue;
        const v = String(value);
        const pending: Pending = { check, name: v, node, ancestors, span: origin, local: null };
        if (check.scope) {
          this.pending.push(pending);
          continue;
        }
        const owners: object[] = [...ancestors, BLOCK];
        // The innermost declaration of an expected kind; otherwise the innermost of any kind.
        const found = owners.flatMap((o) => this.scopes.get(o)?.get(v) ?? []);
        const to = list(check.to);
        const symbol = found.find((s) => to.includes(s.kind)) ?? found[0] ?? null;
        if (!symbol && check.builtins && Object.hasOwn(check.builtins, v)) {
          const expected = check.builtins[v]!;
          if (check.arguments) {
            const given = get(node, check.arguments.ref).length;
            if (given !== expected) {
              this.argumentsMismatch(check, node, origin, v, `${expected}`, `${given}`);
            }
          }
          continue;
        }
        if (symbol && to.includes(symbol.kind)) this.resolved(pending, symbol);
        else this.pending.push({ ...pending, local: symbol });
      }
    }
  }

  /** Reports what is wrong with a name that is `symbol`; when it is nothing, `near` is what may have been meant. */
  private resolved(p: Pending, symbol: Symbol | null, near: Symbol[] = []): void {
    const { check, name, node, span } = p;
    const to = list(check.to);
    if (!symbol) {
      const where = isDotted(name) ? 'by any block of this file or its imports' : 'here';
      const hint = didYouMean(name, near.filter((s) => to.includes(s.kind)).map((s) => s.name));
      this.report(check, span, 'unresolved', `\`${name}\` is not declared ${where}`, node, { value: name }, hint);
      return;
    }
    if (!to.includes(symbol.kind)) {
      this.report(
        { ...check, code: undefined, message: undefined },
        span,
        'wrong-kind',
        `\`${name}\` is a ${symbol.kind}, expected ${to.join(' or ')}`,
        node,
        { value: name },
      );
      return;
    }
    const uses = this.usages.get(symbol.node) ?? [];
    uses.push({ ref: node, ancestors: p.ancestors, span, owner: this });
    this.usages.set(symbol.node, uses);

    if (check.arguments) {
      const a = check.arguments;
      const given = get(node, a.ref).map((x) => String(x.v));
      const expected = get(symbol.node, a.decl).map((x) => String(x.v));
      const optional = a.optional === undefined ? [] : get(symbol.node, a.optional).map((x) => String(x.v));
      for (const field of a.fields ?? []) {
        const value = symbol.node[field];
        if (value === null || value === undefined) continue;
        const nullable = typeof value === 'object' && (value as Obj)['kind'] === 'nullable';
        (nullable ? optional : expected).push(field);
      }
      const same =
        a.compare === 'count'
          ? given.length === expected.length
          : (expected.every((n) => given.includes(n)) || (a.partial !== undefined && node[a.partial] === true)) &&
            given.every((n) => expected.includes(n) || optional.includes(n));
      if (!same) {
        const show = (xs: string[]) => (a.compare === 'count' ? `${xs.length}` : `(${[...xs].sort().join(', ')})`);
        this.argumentsMismatch(check, node, spanOf(node), name, show(expected), show(given));
      }
    }
    if (check.after) this.order(check.after, p, symbol);
    for (const c of check.compare ?? []) this.compare(c, p, symbol.node);
    for (const t of check.target ?? []) {
      if (test(symbol.node, t.when)) {
        this.report(t, span, check.code ?? 'target', `\`${name}\` is not allowed here`, node, { value: name });
      }
    }
  }

  /** Reports a name used before its declaration, or where the branch that declares it may not have been taken. */
  private order(after: NonNullable<RefCheck['after']>, { check, name, node, ancestors, span }: Pending, symbol: Symbol): void {
    const { severity } = check;
    const vars = { value: name };
    if (symbol.owner === this && spanOf(symbol.node).start > span.start) {
      this.report({ severity, message: after.early }, span, 'early', `\`${name}\` is declared further down`, node, vars);
      return;
    }
    const around = [node, ...ancestors];
    const branches = (symbol.owner.ancestorsOf.get(symbol.node) ?? []).filter((a) => after.branches?.includes(String(a['kind'])));
    if (branches.every((b) => around.includes(b))) return;
    this.report({ severity, message: after.skipped }, span, 'skipped', `\`${name}\` is declared in a branch that may be skipped`, node, vars);
  }

  private compare(c: Comparison, { name, node, ancestors, span }: Pending, symbol: Obj): void {
    if ((c.when && !test(node, c.when)) || (c.unless && test(node, c.unless))) return;
    const from = c.of === undefined ? node : [node, ...ancestors].find((a) => list(c.of!).includes(String(a['kind'])));
    const known = ({ v }: Value) => v !== null && v !== undefined;
    const here = (from ? get(from, c.ref) : []).filter(known).map((x) => x.v);
    const there = get(symbol, c.decl).filter(known).map((x) => x.v);
    if (!here.length || !there.length) return;
    const holds = here.every((h) =>
      c.is === 'one of' ? there.includes(h) : there.every((t) => (c.is === 'at least' ? Number(h) >= Number(t) : Number(h) <= Number(t))),
    );
    if (holds) return;
    const vars = { value: name, here: here.join(', '), there: there.join(', ') };
    this.report(c, span, 'compare', `${vars.here} is not ${c.is} ${vars.there}, of \`${name}\``, node, vars);
  }

  private argumentsMismatch(check: RefCheck, node: Obj, span: Span, name: string, expected: string, given: string) {
    const a = check.arguments!;
    this.report(
      { message: a.message, code: a.code, severity: check.severity },
      span,
      'arguments',
      `\`${name}\` takes ${expected}, given ${given}`,
      node,
      { value: name, expected, given },
    );
  }

  private same(check: SameCheck): void {
    const values = (node: Obj, side: Side) =>
      get(node, side.field).flatMap(({ v, origin }) => {
        if (!side.regex) return [{ v: String(v), origin }];
        const re = new RegExp(side.regex, 'g');
        return [...String(v).matchAll(re)].map((m) => ({ v: m[1] ?? m[0], origin }));
      });
    for (const { node } of this.select(check)) {
      const left = values(node, check.same.left);
      const right = values(node, check.same.right);
      for (const l of left) {
        if (!right.some((r) => r.v === l.v)) {
          const message = check.same.missing ?? `\`{value}\` has no match`;
          this.report({ ...check, message }, l.origin, 'mismatch', message, node, { value: l.v });
        }
      }
      for (const r of right) {
        if (!left.some((l) => l.v === r.v)) {
          const message = check.same.extra ?? `\`{value}\` has no match`;
          this.report({ ...check, message }, r.origin, 'mismatch', message, node, { value: r.v });
        }
      }
    }
  }

  private assertion(check: AssertCheck): void {
    for (const { node } of this.select(check)) {
      if (test(node, check.assert)) continue;
      const at = check.at === undefined ? undefined : get(node, check.at)[0];
      const vars: Record<string, string> = at ? { value: String(at.v) } : {};
      this.report(check, at?.origin ?? spanOf(node), 'assert', 'this is not allowed here', node, vars);
    }
  }

  private report(check: Common, span: Span, code: string, text: string, node: Obj, vars: Record<string, string>, hint = '') {
    const message = check.message === undefined ? text : interpolate(check.message, node, vars);
    const found: Found = {
      span,
      code: check.code ?? code,
      severity: check.severity ?? 'error',
      message: message + (/[.!?]$/.test(message) ? hint.replace('; did', ' Did') : hint),
    };
    // Two checks may look at one name, such as one for the block and one for what is around it.
    const again = (f: Found) => f.span.start === span.start && f.code === found.code && f.message === found.message;
    if (!this.found.some(again)) this.found.push(found);
  }
}

/**
 * Runs `cycle` checks over the blocks of one module, after every block linked. Each circle is
 * reported once, at the reference that closes it when nodes are followed in source order.
 */
export function findCycles(checkers: BlockChecker[], checks: Check[]): void {
  checks.forEach((check, index) => {
    if (!('cycle' in check)) return;
    const next = new Map<Obj, { to: Obj; use: Usage }[]>();
    const all = checkers.flatMap((c) => c.cycleNodes(index));
    for (const { node } of all) next.set(node, []);
    for (const { node, uses } of all) {
      for (const use of uses) {
        const from = [use.ref, ...use.ancestors].find((a) => next.has(a));
        if (from) next.get(from)!.push({ to: node, use });
      }
    }
    for (const edges of next.values()) edges.sort((a, b) => a.use.span.start - b.use.span.start);

    const done = new Set<Obj>();
    const path: Obj[] = [];
    const visit = (node: Obj): void => {
      path.push(node);
      const closed = new Set<Obj>();
      for (const { to, use } of next.get(node)!) {
        const at = path.indexOf(to);
        if (at >= 0 && !closed.has(to)) {
          closed.add(to);
          const names = [...path.slice(at), to].map((n) => String(get(n, check.cycle)[0]?.v));
          use.owner.circle(index, use.ref, use.span, names);
        } else if (at < 0 && !done.has(to)) {
          visit(to);
        }
      }
      path.pop();
      done.add(node);
    };
    for (const node of next.keys()) if (!done.has(node)) visit(node);
  });
}

/** Whether a name points into another block, such as `api.todos.Todo`; a number such as `2.5` does not. */
export function isDotted(name: string): boolean {
  return name.includes('.') && !/^-?\d/.test(name);
}

function list(v: string | string[]): string[] {
  return Array.isArray(v) ? v : [v];
}

function spanOf(node: Obj): Span {
  const m = metaOf(node);
  return m ? { start: m.start, end: m.end } : { start: 0, end: 0 };
}

interface Value {
  v: unknown;
  origin: Origin;
}

/** The names at `path`; with several paths, the one name they are together, when the node has each. */
function names(node: Obj, path: string | string[]): Value[] {
  if (typeof path === 'string') return get(node, path);
  const parts = path.map((p) => get(node, p)[0]);
  if (!parts.every((p) => typeof p?.v === 'string' || typeof p?.v === 'number')) return [];
  return [{ v: parts.map((p) => p!.v).join(' '), origin: parts[0]!.origin }];
}

/**
 * Values at `path` under `node`: `a.b`, `a[*]` (every item), `a[k=v]` (items
 * whose `k` is `v`) and `@keys` (an object's keys). Missing fields are skipped.
 */
export function get(node: Obj, path: string): Value[] {
  const root = metaOf(node);
  let current: Value[] = [{ v: node, origin: root ?? { start: 0, end: 0, rule: '' } }];
  for (const segment of path.split('.')) {
    if (segment === '') continue;
    const next: Value[] = [];
    if (segment === '@keys') {
      for (const { v, origin } of current) {
        if (typeof v !== 'object' || v === null || Array.isArray(v)) continue;
        const fields = metaOf(v)?.fields ?? {};
        for (const key of Object.keys(v)) next.push({ v: key, origin: fields[key] ?? origin });
      }
      current = next;
      continue;
    }
    const m = /^([A-Za-z_][\w]*)(?:\[(\*|([\w]+)=([^\]]*))\])?$/.exec(segment);
    if (!m) throw new DefinitionError(`bad path \`${path}\``);
    const [, field, bracket, filterKey, filterValue] = m;
    for (const { v, origin } of current) {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) continue;
      const value = (v as Obj)[field!];
      if (value === undefined) continue;
      const fieldOrigin = metaOf(v)?.fields?.[field!] ?? origin;
      if (bracket === undefined) {
        next.push({ v: value, origin: fieldOrigin });
        continue;
      }
      if (!Array.isArray(value)) continue;
      const items = metaOf(value)?.items ?? [];
      value.forEach((item, i) => {
        if (filterKey !== undefined && String((item as Obj | null)?.[filterKey]) !== filterValue) return;
        next.push({ v: item, origin: items[i] ?? fieldOrigin });
      });
    }
    current = next;
  }
  return current;
}

/**
 * Whether `cond` holds for `node`. A value test (`equals`, `in`, ...) holds
 * when the path has values and every one passes; `exists` tests presence.
 */
export function test(node: Obj, cond: Condition): boolean {
  if (cond.all) return cond.all.every((c) => test(node, c));
  if (cond.any) return cond.any.some((c) => test(node, c));
  if (cond.not) return !test(node, cond.not);
  const values = cond.field === undefined ? [{ v: node, origin: metaOf(node)! }] : get(node, cond.field);
  const present = values.filter((x) => x.v !== null && x.v !== undefined && !(Array.isArray(x.v) && x.v.length === 0));
  if (cond.missing !== undefined && cond.missing !== values.every((x) => x.v === null || x.v === undefined)) return false;
  if (cond.exists !== undefined && cond.exists !== present.length > 0) return false;
  const valueTests = ['equals', 'in', 'matches', 'min', 'max', 'rule'].some((k) => Object.hasOwn(cond, k));
  if (valueTests && present.length === 0) return false;
  return present.every(({ v, origin }) => {
    if (cond.equals !== undefined && v !== cond.equals) return false;
    if (cond.in !== undefined && !cond.in.includes(v)) return false;
    if (cond.matches !== undefined && !new RegExp(cond.matches).test(String(v))) return false;
    if (cond.min !== undefined && !(typeof v === 'number' && v >= cond.min)) return false;
    if (cond.max !== undefined && !(typeof v === 'number' && v <= cond.max)) return false;
    if (cond.rule !== undefined && !list(cond.rule).includes(origin.rule)) return false;
    return true;
  });
}

/** Replaces `{path}` with the first value at that path (or a variable); `{{` is `{`. */
function interpolate(message: string, node: Obj, vars: Record<string, string>): string {
  return message.replace(/\{\{|\}\}|\{([^{}]+)\}/g, (whole, path: string | undefined) => {
    if (whole === '{{') return '{';
    if (whole === '}}') return '}';
    if (Object.hasOwn(vars, path!)) return vars[path!]!;
    const [first] = get(node, path!);
    return first === undefined ? '' : String(first.v);
  });
}
