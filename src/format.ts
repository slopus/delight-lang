// Lays out a Delight file: indentation, spaces and blank lines, for any DSL,
// from its grammar. Where lines break is up to who wrote it. See
// docs/formatting.md.

import { dirname, resolve } from 'node:path';

import type { Grammar, MatchResult, Node } from 'ohm-js';

import { type Definition, hostGrammar, loadModule } from './definition.ts';
import { DefinitionError, Lines, type Span } from './diagnostics.ts';
import { HOST_SYNTAX } from './host.ts';
import { lower, type Template } from './lower.ts';

/** How a symbol stands: with no space before it, with none on either side, or with one on each. */
export type Spacing = 'attached' | 'joined' | 'spaced';
const SPACINGS = ['attached', 'joined', 'spaced'];

/** Spacing by rule and child, from a definition's `format`. */
export type Format = Map<string, Map<number, Spacing>>;

/** Reads the `format` section of a definition file. */
export function readFormat(raw: unknown, file: string, grammar: Grammar): Format {
  const out: Format = new Map();
  if (raw === undefined) return out;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new DefinitionError(`${file}: \`format\` must give rules and the spacing of their symbols`);
  }
  for (const [rule, value] of Object.entries(raw)) {
    if (!(rule in grammar.rules)) throw new DefinitionError(`${file}: \`format\` has \`${rule}\`, which the grammar has no rule for`);
    const children = new Map<number, Spacing>();
    for (const [key, spacing] of Object.entries((value ?? {}) as Record<string, unknown>)) {
      const child = /^\$(\d+)$/.exec(key);
      if (!child || !SPACINGS.includes(spacing as string)) {
        throw new DefinitionError(`${file}: \`format\` of \`${rule}\`: expected a child and one of ${SPACINGS.join(', ')}, such as \`$1: attached\``);
      }
      children.set(Number(child[1]), spacing as Spacing);
    }
    out.set(rule, children);
  }
  return out;
}

/** The file cannot be laid out: it does not parse. */
export class FormatError extends Error {
  readonly line: number;
  readonly column: number;

  constructor(message: string, line: number, column: number) {
    super(message);
    this.line = line;
    this.column = column;
  }
}

interface Token {
  start: number;
  end: number;
  text: string;
  /** `comment`s are taken from between the others. */
  kind: 'name' | 'keyword' | 'symbol' | 'comment';
  spacing?: Spacing | undefined;
  /** It opens or closes a pair of brackets of one rule. */
  opens?: boolean;
  closes?: boolean;
  closed?: boolean;
  /** The line it starts goes on with something begun earlier in the same brackets. */
  continues?: boolean;
}

const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '<': '>' };

/** What a definition says of its text. */
type Language = Pick<Definition, 'grammar' | 'start' | 'format' | 'syntax'>;

export interface FormatOptions {
  /** The source file's path; modules resolve from its folder. */
  file?: string;
  load?: (id: string, fromDir: string) => Definition;
}

export function format(source: string, options: FormatOptions = {}): string {
  const src = source.replace(/\r\n?/g, '\n');
  const load = options.load ?? loadModule;
  const dir = options.file === undefined ? process.cwd() : dirname(resolve(options.file));
  const first = read(src, dir, load);
  const out = layout(src, first.tokens);
  if (out === src) return out;
  // Whatever a grammar does with spaces, a file never comes to mean something else.
  let after: string | null = null;
  try {
    after = read(out, dir, load).meaning;
  } catch (e) {
    if (!(e instanceof FormatError)) throw e;
  }
  if (after !== first.meaning) {
    throw new FormatError('formatting this file would change what it means; the `format` of its DSL is wrong', 1, 1);
  }
  return out;
}

/** The tokens of a file, blocks included, and its ASTs as text. */
function read(src: string, dir: string, load: (id: string, dir: string) => Definition): { tokens: Token[]; meaning: string } {
  const lines = new Lines(src);
  const fail = (offset: number, message: string): never => {
    const { line, column } = lines.position(offset);
    throw new FormatError(message, line, column);
  };
  const parse = (grammar: Grammar, text: string, start: string, offset: number): MatchResult => {
    const match = grammar.match(text, start);
    if (match.failed()) {
      fail(offset + (match.getRightmostFailurePosition() ?? 0), `expected ${match.getExpectedText()}`);
    }
    return match;
  };

  const host = hostGrammar();
  const match = parse(host.grammar, src, 'File', 0);
  const comments = commentPattern(HOST_SYNTAX);
  const modules = new Map<string, Definition>();
  const tokens: Token[] = [];
  const meaning: unknown[] = [lower(host.grammar, match, withoutBodies(host.ast), 0, src).ast];
  const items = lower(host.grammar, match, host.ast, 0, src).ast as Record<string, string | null>[];
  const spans = childSpans(match);
  items.forEach((item, i) => {
    const span = spans[i]!;
    if (item['kind'] === 'use') {
      const id = item['module']!;
      try {
        modules.set(item['alias'] ?? id.split('/').pop()!, load(id, dir));
      } catch (e) {
        if (!(e instanceof DefinitionError)) throw e;
        fail(span.start, `cannot load \`${id}\`: ${e.message}`);
      }
    }
    if (item['kind'] !== 'block') {
      tokens.push(...between(src, span, comments));
      return;
    }
    const definition = modules.get(item['keyword']!) ?? fail(span.start, `\`${item['keyword']}\` is not a module this file uses`);
    const open = span.end - item['body']!.length;
    const braces = src[open] === '{';
    const from = braces ? open + 1 : open;
    const end = braces ? span.end - 1 : span.end;
    const body = parse(definition.grammar, src.slice(from, end), definition.start, from);
    meaning.push(lower(definition.grammar, body, definition.ast, from, src).ast);
    tokens.push(...between(src, { start: span.start, end: open }, comments));
    if (braces) tokens.push({ start: open, end: from, text: '{', kind: 'symbol', opens: true });
    tokens.push(...tokensOf(body, definition, from));
    if (braces) tokens.push({ start: end, end: end + 1, text: '}', kind: 'symbol', closes: true });
  });
  // Comments of a block may be another kind than the file's, but Delight's own rule holds in both.
  const definitions = [...modules.values()].map((d) => commentPattern(d.syntax));
  return { tokens: withComments(src, tokens, [comments, ...definitions]), meaning: JSON.stringify(meaning) };
}

/** A block's text has its spaces in it, so it is compared as AST only. */
function withoutBodies(ast: Record<string, Template>): Record<string, Template> {
  return { ...ast, body: { $literal: null }, rest: { $literal: null } };
}

/** Where each thing in a file is. */
function childSpans(match: MatchResult): Span[] {
  const spans: Span[] = [];
  walk(match, (node) => {
    if (!['Use', 'Import', 'Block', 'wholeBlock'].includes(node.ctorName)) return true;
    spans.push({ start: node.source.startIdx, end: node.source.endIdx });
    return false;
  });
  return spans;
}

/** Visits the nodes of a parse from the outside in; `visit` returns whether to go into one. */
function walk(match: MatchResult, visit: (node: Node) => boolean): void {
  const go = (node: Node): void => {
    if (visit(node)) node.children.forEach(go);
  };
  // Ohm gives nodes only to semantics.
  const semantics = (match as unknown as { matcher: { grammar: Grammar } }).matcher.grammar.createSemantics();
  semantics.addOperation<void>('walk', {
    _nonterminal(this: Node) {
      go(this);
    },
    _iter() {},
    _terminal() {},
  });
  semantics(match)['walk']();
}

/** The words and strings of a `use` line, an `import` line or the start of a block. */
function between(src: string, span: Span, comments: RegExp): Token[] {
  const out: Token[] = [];
  let at = span.start;
  while (at < span.end) {
    const space = /\s+/y;
    space.lastIndex = at;
    const comment = new RegExp(comments.source, comments.flags);
    comment.lastIndex = at;
    const word = /"(?:\\[\s\S]|[^"\\])*"|[^\s"]+/y;
    word.lastIndex = at;
    const text = (space.exec(src) ?? comment.exec(src))?.[0];
    if (text !== undefined) {
      at += text.length;
      continue;
    }
    const token = word.exec(src)![0].slice(0, span.end - at);
    out.push({ start: at, end: at + token.length, text: token, kind: 'keyword', continues: at > span.start });
    at += token.length;
  }
  return out;
}

/** The tokens of a block's body. */
function tokensOf(match: MatchResult, language: Language, offset: number): Token[] {
  const { grammar, format, syntax } = language;
  const out: Token[] = [];
  const parametric = (rule: string) => (grammar.rules[rule] as unknown as { formals: string[] }).formals.length > 0;
  const keyword = (rule: string): boolean => {
    const node = syntax.rules.get(rule.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase());
    return parametric(rule) || node?.t === 'string' || (node?.t === 'choice' && node.of.every((n) => n.t === 'string'));
  };
  const push = (node: Node, kind: Token['kind'], spacing: Spacing | undefined): Token | null => {
    const { startIdx, endIdx, contents } = node.source;
    if (startIdx === endIdx) return null;
    const token: Token = { start: offset + startIdx, end: offset + endIdx, text: contents, kind, spacing };
    out.push(token);
    return token;
  };
  /**
   * `begun` holds where each thing began that goes on in these brackets; `own` collects the
   * symbols of the rule being read.
   */
  const go = (node: Node, rule: string, child: number, begun: number[], own: Token[]): void => {
    const spacing = format.get(rule)?.get(child);
    if (node.isTerminal()) {
      const token = push(node, /^\w+$/.test(node.sourceString) ? 'keyword' : 'symbol', spacing);
      if (!token) return;
      // `|` before each of several stands in line with the first.
      const first = own[0];
      const repeats = first !== undefined && first.text === token.text && first.start === begun.at(-1);
      token.continues = begun.some((b) => b < token.start && !(repeats && b === first.start));
      own.push(token);
      return;
    }
    if (node.isIteration()) {
      // Children of `("|" x)+` come one column after the other.
      node.children.forEach((c) => go(c, rule, child, begun, own));
      return;
    }
    const name = node.ctorName;
    if (/^[a-z]/.test(name)) {
      const token = push(node, keyword(name) ? 'keyword' : 'name', spacing);
      if (token) token.continues = begun.some((b) => b < token.start);
      return;
    }
    if (parametric(name)) {
      // `Items<x>` is part of the rule it is written in, and its items stand side by side.
      node.children.forEach((c) => go(c, rule, child, begun, own));
      return;
    }
    const start = offset + node.source.startIdx;
    const inside = name === language.start ? begun : [...begun, start];
    const symbols: Token[] = [];
    // What a bracket of this rule holds begins anew.
    let current = inside;
    node.children.forEach((c, i) => {
      const before = symbols.length;
      const closing = symbols.findLast((s) => s.opens && !s.closed);
      const text = c.isTerminal() ? c.sourceString : '';
      if (closing && text === PAIRS[closing.text]) current = inside;
      go(c, name, i, current, symbols);
      const last = symbols.at(-1);
      if (symbols.length === before || !last || !c.isTerminal()) return;
      if (closing && text === PAIRS[closing.text]) {
        last.closes = true;
        closing.closed = true;
      } else if (text in PAIRS && node.children.slice(i + 1).some((n) => n.isTerminal() && n.sourceString === PAIRS[text])) {
        last.opens = true;
        current = [];
      }
    });
  };
  walk(match, (node) => {
    go(node, language.start, 0, [], []);
    return false;
  });
  // Columns of an iteration are read one after the other; the text has them mixed.
  return out.sort((a, b) => a.start - b.start);
}

/** Matches one comment, by the rules the grammar allows anywhere. */
function commentPattern(syntax: Pick<Definition['syntax'], 'rules' | 'extras'>): RegExp {
  const sources = syntax.extras.map((rule) => {
    const node = syntax.rules.get(rule)!;
    if (node.t !== 'token') throw new DefinitionError(`comments are one token; \`${rule}\` is not`);
    return `(?:${node.regex})`;
  });
  return new RegExp(sources.join('|'), 'yu');
}

function withComments(src: string, tokens: Token[], patterns: RegExp[]): Token[] {
  const out: Token[] = [];
  let at = 0;
  for (const token of [...tokens, null]) {
    const end = token?.start ?? src.length;
    while (at < end) {
      if (/\s/.test(src[at]!)) {
        at++;
        continue;
      }
      const found = patterns
        .map((p) => {
          p.lastIndex = at;
          return p.exec(src)?.[0];
        })
        .find((t) => t !== undefined);
      if (!found) throw new DefinitionError(`cannot format: \`${src.slice(at, end).trim()}\` is neither a token nor a comment`);
      out.push({ start: at, end: at + found.length, text: found.trimEnd(), kind: 'comment', continues: token?.continues ?? false });
      at += found.length;
    }
    if (!token) break;
    out.push(token);
    at = token.end;
  }
  return out;
}

const INDENT = 2;

function layout(src: string, tokens: Token[]): string {
  let out = '';
  /** The indentation of the lines that opened the brackets still open. */
  const open: number[] = [];
  let indent = 0;
  tokens.forEach((token, i) => {
    const before = tokens[i - 1];
    const gap = before ? src.slice(before.end, token.start) : '';
    const breaks = gap.split('\n').length - 1;
    if (before && breaks === 0) {
      out += space(before, token, gap.length > 0);
    } else {
      const blank = breaks > 1 && !before!.opens && !token.closes;
      const inner = open.length ? open.at(-1)! + INDENT : 0;
      // A comment before a closing bracket belongs to what is inside.
      indent = token.closes ? open.at(-1)! : inner + (token.continues && !closesNext(tokens, i) ? INDENT : 0);
      out += `${before ? '\n' : ''}${blank ? '\n' : ''}${' '.repeat(indent)}`;
    }
    out += token.text;
    if (token.opens) open.push(indent);
    if (token.closes) open.pop();
  });
  return out === '' ? '' : `${out}\n`;
}

function closesNext(tokens: Token[], at: number): boolean {
  return tokens[at]!.kind === 'comment' && tokens.slice(at).find((t) => t.kind !== 'comment')?.closes === true;
}

/** What goes between two tokens of a line. */
function space(a: Token, b: Token, spaced: boolean): string {
  if (a.kind === 'comment' || b.kind === 'comment') return ' ';
  if (a.spacing === 'joined' || b.spacing === 'joined' || b.spacing === 'attached') return '';
  if (a.spacing === 'spaced' || b.spacing === 'spaced') return ' ';
  if (a.opens && b.closes) return '';
  if (a.opens) return a.text === '{' ? ' ' : '';
  if (b.closes) return b.text === '}' ? ' ' : '';
  if (/^[,;:]$/.test(b.text)) return '';
  if (/^[,;:]$/.test(a.text)) return ' ';
  if (b.opens && b.text === '{') return ' ';
  if (b.opens && (b.text === '(' || b.text === '<') && a.kind === 'name') return '';
  if ([a.text, b.text].some((t) => t === '=' || t === '|')) return ' ';
  // Any other symbol may mean anything, so it stays as it was written.
  return spaced ? ' ' : '';
}
