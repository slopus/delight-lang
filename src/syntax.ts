// Turns a definition's Ohm grammar into a tree-sitter grammar, and its
// `highlight` into highlight queries. What carries over and what does not is
// described in docs/highlighting.md.

import * as ohm from 'ohm-js';

import { DefinitionError, didYouMean } from './diagnostics.ts';
import type { Colour, RuleHighlight } from './highlight.ts';
import type { Template } from './lower.ts';

/** A tree-sitter rule. None matches the empty string: what may be empty is `optional` where it is used. */
export type Node =
  | { t: 'string'; value: string }
  | { t: 'token'; regex: string; immediate?: boolean }
  | { t: 'symbol'; name: string }
  | { t: 'seq' | 'choice'; of: Node[] }
  /** `right`: on doubt, goes on rather than ending. */
  | { t: 'repeat1' | 'optional' | 'immediate' | 'right'; of: Node }
  /** Where several fit, the one with the highest value wins. */
  | { t: 'dynamic'; value: number; of: Node }
  | { t: 'field'; name: string; of: Node }
  | { t: 'alias'; of: Node; name: string };

/** One line of highlights.scm: a node or a literal, where it is, and its colour. */
export interface Highlight {
  parent: string | null;
  field: string | null;
  /** The node's name, or a literal in quotes. */
  node: string;
  colours: Colour[];
}

export interface Syntax {
  rules: Map<string, Node>;
  /** Rules that may stand anywhere, such as comments. */
  extras: string[];
  word: string;
  /** Whether a whole block may be empty. */
  emptyStart: boolean;
  highlights: Highlight[];
}

export interface SyntaxSource {
  grammar: ohm.Grammar;
  start: string;
  ast: Record<string, Template>;
  highlight: Map<string, RuleHighlight>;
}

/** The rule of Base that names are made of; keywords are told apart from it. */
const WORD = 'name';

const BUILTIN_CLASSES: Record<string, string> = {
  letter: '\\p{L}',
  lower: '\\p{Ll}',
  upper: '\\p{Lu}',
  unicodeLtmo: '\\p{Lt}\\p{Lm}\\p{Lo}',
};

type Expr = ohm.PExpr & {
  obj: string;
  from: string;
  to: string;
  expr: Expr;
  terms: Expr[];
  factors: Expr[];
  ruleName: string;
  args: Expr[];
  category: string;
  getArity(): number;
  isNullable(grammar: ohm.Grammar): boolean;
  substituteParams(args: Expr[]): Expr;
};
const { Alt, Apply, Iter, Lex, Lookahead, Not, Opt, Range, Seq, Terminal, UnicodeChar } = ohm.pexprs;

/** Something of a rule that is visible in the tree: a literal, or the nodes one of its children can be. */
interface Leaf {
  child: number;
  literal?: string;
  rule?: string;
}

/** How a rule appears in the tree. */
type Shape =
  /** Only its alternatives do: `Decl = State | Eager`. */
  | 'hidden'
  /** One token, a choice of keywords, or names joined by punctuation, such as `a.b.c`. */
  | 'text'
  | 'parts';

export function toSyntax(source: SyntaxSource): Syntax {
  return new Converter(source).run();
}

class Converter {
  private readonly source: SyntaxSource;
  private readonly rules = new Map<string, Node>();
  private readonly leaves = new Map<string, Leaf[]>();
  private readonly names = new Map<string, string>();
  private readonly shapes = new Map<string, Shape>();
  private readonly fieldNames = new Map<string, Map<number, string>>();

  constructor(source: SyntaxSource) {
    this.source = source;
  }

  run(): Syntax {
    const { grammar, start, highlight } = this.source;
    this.visit(start);
    if (this.shapes.get(start) === 'hidden') {
      throw new DefinitionError(`start rule \`${start}\` must have parts of its own, such as \`${start} = Decl*\``);
    }
    // Keywords are told apart from names even in a language that has none.
    this.visit(WORD);
    const extras = this.extras();
    for (const rule of extras) this.visit(rule);
    for (const rule of highlight.keys()) this.known(rule);
    return {
      rules: new Map([...this.rules].map(([rule, node]) => [this.nodeName(rule), node])),
      extras: extras.map((r) => this.nodeName(r)),
      word: this.nodeName(WORD),
      emptyStart: this.body(start).isNullable(grammar),
      highlights: this.highlights(),
    };
  }

  // ---- Rules ----

  private body(rule: string): Expr {
    return (this.source.grammar.rules[rule] as unknown as { body: Expr }).body;
  }

  private known(rule: string): void {
    if (!(rule in this.source.grammar.rules)) {
      const hint = didYouMean(rule, Object.keys(this.source.grammar.rules));
      throw new DefinitionError(`\`highlight\` colours \`${rule}\`, which the grammar has no rule for${hint}`);
    }
    const h = this.source.highlight.get(rule)!;
    if (this.shapes.get(rule) === 'hidden' && ('whole' in h || [...h.children.keys()].some((n) => n !== 0))) {
      throw new DefinitionError(
        `\`highlight\` colours \`${rule}\`, which is only a choice of other rules; colour those, or its names as \`$0\``,
      );
    }
  }

  /** Converts a rule and every rule it uses, once. */
  private visit(rule: string): void {
    if (this.shapes.has(rule)) return;
    const body = this.body(rule);
    const lexical = /^[a-z]/.test(rule);
    // A rule that makes something of its one child, such as `EventRef = qualified`, is a node.
    const template = this.source.ast[rule];
    const shape: Shape = passes(body) && (template === undefined || template === '$0') ? 'hidden' : lexical ? 'text' : 'parts';
    this.shapes.set(rule, shape);
    this.leaves.set(rule, []);
    // In the order they are met, so the start rule is first.
    this.rules.set(rule, { t: 'choice', of: [] });
    if (rule === WORD) {
      this.set(rule, { t: 'token', regex: this.regex(body) });
    } else if (shape === 'text') {
      this.set(rule, this.text(rule, body));
    } else {
      this.set(rule, this.parts(rule, body, 0) ?? { t: 'choice', of: [] });
    }
  }

  private set(rule: string, node: Node): void {
    const name = this.nodeName(rule);
    const other = this.names.get(name);
    if (other !== undefined && other !== rule) {
      throw new DefinitionError(`rules \`${other}\` and \`${rule}\` would both be the node \`${name}\``);
    }
    this.names.set(name, rule);
    this.rules.set(rule, node);
  }

  private nodeName(rule: string): string {
    const name = rule.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    return this.shapes.get(rule) === 'hidden' ? `_${name}` : name;
  }

  /** What `e` matches when it is not empty, or null when it always is. `at` is its first child's number. */
  private parts(rule: string, e: Expr, at: number, inside = false): Node | null {
    if (e instanceof Terminal) {
      if (e.obj === '') return null;
      this.leaf(rule, { child: at, literal: e.obj });
      return { t: 'string', value: e.obj };
    }
    // Lookahead decides between alternatives; here the parser generator does.
    if (e instanceof Not || e instanceof Lookahead) return null;
    if (e instanceof Alt) {
      return choice(e.terms.map((t) => this.parts(rule, t, at, inside)).filter((n) => n !== null));
    }
    if (e instanceof Iter) {
      const of = this.parts(rule, e.expr, at, inside);
      if (!of) return null;
      return e instanceof Opt ? of : { t: 'repeat1', of };
    }
    if (e instanceof Seq) {
      const items: { node: Node; empty: boolean }[] = [];
      let child = at;
      for (const f of e.factors) {
        const node = this.parts(rule, f, child, inside);
        if (node) items.push({ node, empty: f.isNullable(this.source.grammar) });
        // Within an expanded `Items<x>` everything is the one child it was written as.
        if (!inside) child += f.getArity();
      }
      return sequence(items);
    }
    if (e instanceof Apply) {
      if (e.args.length > 0) {
        const body = this.body(e.ruleName).substituteParams(e.args);
        const literal = keyword(body);
        if (literal === null) return this.parts(rule, body, at, true);
        this.leaf(rule, { child: at, literal });
        return { t: 'string', value: literal };
      }
      if (e.ruleName === 'end') return null;
      this.visit(e.ruleName);
      this.leaf(rule, { child: at, rule: e.ruleName });
      const symbol: Node = { t: 'symbol', name: this.nodeName(e.ruleName) };
      const field = this.shapes.get(rule) === 'hidden' ? undefined : this.field(rule, at);
      return field === undefined ? symbol : { t: 'field', name: field, of: symbol };
    }
    if (e instanceof Lex) return { t: 'token', regex: this.regex(e.expr) };
    return { t: 'token', regex: this.regex(e) };
  }

  /** A lexical rule: a choice of keywords, names joined by punctuation, or one token. */
  private text(rule: string, e: Expr): Node {
    const literals = (e instanceof Alt ? e.terms : [e]).map((t) => this.literalOf(t));
    if (literals.every((l) => l !== null)) {
      for (const literal of literals) this.leaf(rule, { child: 0, literal });
      return choice(literals.map((value) => ({ t: 'string', value })))!;
    }
    if (!this.hasWord(e)) return { t: 'token', regex: this.regex(e) };
    this.visit(WORD);
    return this.joined(rule, e, false)!;
  }

  /** `ident ("." ident)*`: the first part is a token of its own, and no space may come before the rest. */
  private joined(rule: string, e: Expr, immediate: boolean): Node | null {
    if (e instanceof Not || e instanceof Lookahead) return null;
    if (e instanceof Apply && e.args.length === 0 && this.hasWord(e)) {
      if (!this.isWord(e)) return this.joined(rule, this.body(e.ruleName), immediate);
      const name = this.nodeName(WORD);
      if (!immediate) return { t: 'symbol', name };
      return { t: 'alias', of: { t: 'token', regex: this.regex(e), immediate: true }, name };
    }
    if (!this.hasWord(e)) {
      if (e instanceof Terminal && !immediate) return { t: 'string', value: e.obj };
      if (e instanceof Terminal) return { t: 'immediate', of: { t: 'string', value: e.obj } };
      return { t: 'token', regex: this.regex(e), immediate };
    }
    if (e instanceof Alt) {
      return choice(e.terms.map((t) => this.joined(rule, t, immediate)).filter((n) => n !== null));
    }
    if (e instanceof Iter) {
      const of = this.joined(rule, e.expr, true);
      if (!of || !immediate) throw new DefinitionError(`\`${rule}\` must start with one name or symbol to be highlighted`);
      return e instanceof Opt ? of : { t: 'repeat1', of };
    }
    if (e instanceof Seq) {
      const items: { node: Node; empty: boolean }[] = [];
      for (const f of e.factors) {
        const node = this.joined(rule, f, immediate || items.length > 0);
        if (node) items.push({ node, empty: f.isNullable(this.source.grammar) });
      }
      return sequence(items);
    }
    throw new DefinitionError(`\`${rule}\` cannot be highlighted: \`${e.toString()}\``);
  }

  /** Whether `e` is made of names. */
  private hasWord(e: Expr, seen: Set<string> = new Set()): boolean {
    if (e instanceof Not || e instanceof Lookahead) return false;
    if (e instanceof Alt) return e.terms.some((t) => this.hasWord(t, seen));
    if (e instanceof Seq) return e.factors.some((f) => this.hasWord(f, seen));
    if (e instanceof Iter || e instanceof Lex) return this.hasWord(e.expr, seen);
    if (!(e instanceof Apply)) return false;
    if (e.ruleName === WORD) return true;
    if (seen.has(e.ruleName)) return false;
    seen.add(e.ruleName);
    return e.args.some((a) => this.hasWord(a, seen)) || this.hasWord(this.body(e.ruleName), seen);
  }

  /** Whether `e` is Base's `name`, through rules such as `ident = ~reserved name`. */
  private isWord(e: Expr): boolean {
    if (!(e instanceof Apply)) return false;
    if (e.ruleName === WORD) return true;
    const only = passed(this.body(e.ruleName));
    return only?.length === 1 && this.isWord(only[0]!);
  }

  /** The keyword `e` always is, or null. */
  private literalOf(e: Expr): string | null {
    if (e instanceof Apply && e.args.length > 0) return keyword(this.body(e.ruleName).substituteParams(e.args));
    return keyword(e);
  }

  /** What is skipped between parts besides whitespace: the rules `space` was extended with. */
  private extras(): string[] {
    const out: string[] = [];
    const find = (e: Expr) => {
      if (e instanceof Alt) e.terms.forEach(find);
      else if (e instanceof Apply) out.push(e.ruleName);
    };
    find(this.body('space'));
    return out;
  }

  // ---- Tokens ----

  private regex(e: Expr, seen: string[] = []): string {
    if (e instanceof Terminal) return escape(e.obj);
    const cls = this.charClass(e);
    if (cls !== null) return /^\\p\{\w+\}$/.test(cls) ? cls : `[${cls}]`;
    if (e === (ohm.pexprs.any as unknown)) return '[\\s\\S]';
    if (e instanceof Not || e instanceof Lookahead) return '';
    if (e instanceof Alt) return `(?:${e.terms.map((t) => this.regex(t, seen)).join('|')})`;
    if (e instanceof Iter) {
      const of = this.regex(e.expr, seen);
      const op = e instanceof Opt ? '?' : e.isNullable(this.source.grammar) ? '*' : '+';
      return `${/^(\[(\\.|[^\]\\])*\]|\(\?:.*\)|\\p\{\w+\}|\\?.)$/.test(of) ? of : `(?:${of})`}${op}`;
    }
    if (e instanceof Seq) {
      let out = '';
      e.factors.forEach((f, i) => {
        const next = e.factors[i + 1];
        if (f instanceof Not && next !== undefined && isAny(next)) return;
        const before = e.factors[i - 1];
        if (isAny(f) && before instanceof Not) {
          const excluded = this.charClass(before.expr);
          if (excluded === null) {
            throw new DefinitionError(`cannot highlight \`${e.toString()}\`: \`~x any\` needs single characters`);
          }
          out += `[^${excluded}]`;
          return;
        }
        out += this.regex(f, seen);
      });
      return out;
    }
    if (e instanceof Apply) {
      if (seen.includes(e.ruleName)) {
        throw new DefinitionError(`cannot highlight \`${e.ruleName}\`: a lexical rule may not contain itself`);
      }
      const body = this.body(e.ruleName);
      return this.regex(e.args.length ? body.substituteParams(e.args) : body, [...seen, e.ruleName]);
    }
    throw new DefinitionError(`cannot highlight \`${e.toString()}\``);
  }

  /** The inside of `[...]` for an expression that matches exactly one of a set of characters. */
  private charClass(e: Expr): string | null {
    if (e instanceof Terminal) return [...e.obj].length === 1 ? escapeClass(e.obj) : null;
    if (e instanceof Range) return `${escapeClass(e.from)}-${escapeClass(e.to)}`;
    if (e instanceof UnicodeChar) return `\\p{${e.category}}`;
    if (e instanceof Alt) {
      const parts = e.terms.map((t) => this.charClass(t));
      return parts.every((p) => p !== null) ? parts.join('') : null;
    }
    if (e instanceof Apply && e.args.length === 0 && !isAny(e) && e.ruleName in this.source.grammar.rules) {
      return BUILTIN_CLASSES[e.ruleName] ?? (this.recursive(e.ruleName) ? null : this.charClass(this.body(e.ruleName)));
    }
    return null;
  }

  private recursive(rule: string): boolean {
    const uses = (e: Expr, seen: Set<string>): boolean => {
      if (e instanceof Alt) return e.terms.some((t) => uses(t, seen));
      if (!(e instanceof Apply)) return false;
      if (e.ruleName === rule) return true;
      if (seen.has(e.ruleName)) return false;
      seen.add(e.ruleName);
      return uses(this.body(e.ruleName), seen);
    };
    return uses(this.body(rule), new Set());
  }

  // ---- Fields and colours ----

  private leaf(rule: string, leaf: Leaf): void {
    this.leaves.get(rule)!.push(leaf);
  }

  /** A child's field: the AST key it becomes, or `child_n` when only `highlight` names it. */
  private field(rule: string, child: number): string | undefined {
    let fields = this.fieldNames.get(rule);
    if (!fields) {
      fields = new Map();
      this.fieldNames.set(rule, fields);
      const template = this.source.ast[rule];
      if (typeof template === 'object' && template !== null && !Array.isArray(template)) {
        for (const [key, value] of Object.entries(template)) {
          const children = [...new Set(childrenIn(value))];
          if (/^[a-z]\w*$/i.test(key) && children.length === 1 && !fields.has(children[0]!)) {
            fields.set(children[0]!, key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase());
          }
        }
      }
      const h = this.source.highlight.get(rule);
      if (h && 'children' in h) {
        for (const n of h.children.keys()) if (!fields.has(n)) fields.set(n, `child_${n}`);
      }
    }
    return fields.get(child);
  }

  /**
   * The nodes a child can be that are only text and have no colour of their own, with the colour a
   * choice such as `Value` gives them where the rule using it gives none.
   */
  private plain(rule: string): Map<string, Colour[] | null> {
    const shape = this.shapes.get(rule);
    if (shape === 'hidden') {
      const h = this.source.highlight.get(rule);
      const own = h && 'children' in h ? h.children.get(0)! : null;
      const out = new Map<string, Colour[] | null>();
      for (const l of this.leaves.get(rule)!) {
        if (l.rule) for (const [name, colours] of this.plain(l.rule)) out.set(name, own ?? colours);
      }
      return out;
    }
    if (shape === 'parts' || this.source.highlight.has(rule)) return new Map();
    // Keywords, such as `GET`, get the colour of keywords.
    return new Map(this.leaves.get(rule)!.some((l) => l.literal !== undefined) ? [] : [[rule, null]]);
  }

  private highlights(): Highlight[] {
    const out: Highlight[] = [];
    /** Every literal, by the rules it is in; null where the rule's own colour covers it. */
    const literals = new Map<string, Map<string, Colour[] | null>>();
    for (const [rule, leaves] of this.leaves) {
      if (this.shapes.get(rule) === 'hidden') continue;
      const parent = this.nodeName(rule);
      const h = this.source.highlight.get(rule);
      const children = h && 'children' in h ? h.children : new Map<number, Colour[]>();
      const used = new Set<number>();
      if (h && 'whole' in h) out.push({ parent: null, field: null, node: parent, colours: h.whole });
      const seen = new Set<string>();
      const whole = this.rules.get(rule)!;
      for (const { child, literal, rule: target } of leaves) {
        const given = children.get(child);
        // tree-sitter shows a rule that is one keyword as a node without the keyword in it.
        if (whole.t === 'string') {
          if (h && 'whole' in h) continue;
          used.add(child);
          out.push({ parent: null, field: null, node: parent, colours: given ?? [{ as: literalColour(literal!) }] });
          continue;
        }
        if (literal !== undefined) {
          const colour = h && 'whole' in h ? null : (given ?? [{ as: literalColour(literal) }]);
          if (given && /\w/.test(literal)) used.add(child);
          const by = literals.get(literal) ?? new Map<string, Colour[] | null>();
          literals.set(literal, by);
          by.set(parent, given && !/\w/.test(literal) ? [{ as: literalColour(literal) }] : colour);
          continue;
        }
        const nodes = this.plain(target!);
        if (h && 'whole' in h) continue;
        if (!given && [...nodes.values()].includes(null)) {
          throw new DefinitionError(
            `\`highlight\` gives no colour to \`$${child}\` of \`${rule}\` (\`${target}\`); add \`${rule}: { $${child}: variable }\` or another colour`,
          );
        }
        if (nodes.size) used.add(child);
        for (const [n, fallback] of nodes) {
          const key = `${child} ${n}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ parent, field: this.field(rule, child) ?? null, node: this.nodeName(n), colours: (given ?? fallback)! });
        }
      }
      for (const n of children.keys()) {
        if (!used.has(n)) {
          throw new DefinitionError(`\`highlight\` colours \`$${n}\` of \`${rule}\`, which is no name or keyword`);
        }
      }
    }
    for (const [literal, by] of literals) {
      const node = JSON.stringify(literal);
      const all = [...by.values()];
      const same = all.every((c) => c !== null && JSON.stringify(c) === JSON.stringify(all[0]));
      if (same) out.push({ parent: null, field: null, node, colours: all[0]! });
      else for (const [parent, colours] of by) if (colours) out.push({ parent, field: null, node, colours });
    }
    return out;
  }
}

function literalColour(literal: string): string {
  if (/^\w+$/.test(literal)) return 'keyword';
  if (/^[()[\]{}<>]$/.test(literal)) return 'punctuation.bracket';
  if (/^[,.:;]+$/.test(literal)) return 'punctuation.delimiter';
  return 'operator';
}

function isAny(e: Expr): boolean {
  return e === (ohm.pexprs.any as unknown) || (e instanceof Apply && e.ruleName === 'any');
}

/** The rules `e` is a choice of, when it is nothing else. */
function passed(e: Expr): Expr[] | null {
  const terms = e instanceof Alt ? e.terms : [e];
  const out = terms.map((t) => {
    const factors = t instanceof Seq ? t.factors.filter((f) => !(f instanceof Not || f instanceof Lookahead)) : [t];
    const [only] = factors;
    return factors.length === 1 && only instanceof Apply && only.args.length === 0 && !isAny(only) ? only : null;
  });
  return out.every((o) => o !== null) ? out : null;
}

function passes(e: Expr): boolean {
  return passed(e) !== null;
}

/** The word `e` always is: `"lazy" ~(alnum | "_")`. */
function keyword(e: Expr): string | null {
  if (e instanceof Terminal) return /^\w+$/.test(e.obj) ? e.obj : null;
  if (!(e instanceof Seq)) return null;
  const factors = e.factors.filter((f) => !(f instanceof Not || f instanceof Lookahead));
  return factors.length === 1 ? keyword(factors[0]!) : null;
}

/** The child numbers a template refers to. */
function childrenIn(t: Template): number[] {
  if (typeof t === 'string') {
    const m = /^\$(\d+)$/.exec(t);
    return m ? [Number(m[1])] : [];
  }
  // What `$filter` picks out of a list says nothing of the rest of it.
  if (typeof t !== 'object' || t === null || '$filter' in t || '$single' in t) return [];
  return Object.values(t).flatMap(childrenIn);
}

function choice(of: Node[]): Node | null {
  const unique = [...new Map(of.map((n) => [JSON.stringify(n), n])).values()];
  if (unique.length === 0) return null;
  return unique.length === 1 ? unique[0]! : { t: 'choice', of: unique };
}

/** A sequence that is not empty, of items that may be. */
function sequence(items: { node: Node; empty: boolean }[]): Node | null {
  const optional = (i: { node: Node; empty: boolean }): Node => (i.empty ? { t: 'optional', of: i.node } : i.node);
  const seq = (of: Node[]): Node => {
    const flat = of.flatMap((n) => (n.t === 'seq' ? n.of : [n]));
    return flat.length === 1 ? flat[0]! : { t: 'seq', of: flat };
  };
  if (items.length === 0) return null;
  if (items.some((i) => !i.empty)) return seq(items.map(optional));
  return choice(items.map((item, i) => seq([item.node, ...items.slice(i + 1).map(optional)])));
}

function escape(s: string): string {
  return [...s].map((c) => (/[\\^$.*+?()[\]{}|/]/.test(c) ? `\\${c}` : control(c))).join('');
}

function escapeClass(s: string): string {
  return [...s].map((c) => (/[\\\]^\-[/]/.test(c) ? `\\${c}` : control(c))).join('');
}

function control(c: string): string {
  const named: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };
  if (named[c]) return named[c];
  const code = c.codePointAt(0)!;
  return code < 32 ? `\\x${code.toString(16).padStart(2, '0')}` : c;
}
