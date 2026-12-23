// The tree-sitter grammar of Delight files: `use` and `import` lines, and
// blocks. What is inside a block belongs to the grammar of its module, which
// injections.scm names. Keep it in step with host.ohm; its colours are in
// host.scm.
//
// It is more lenient than Ohm, so code keeps its colours while it is typed: a
// brace may stay open until the end of the file, and a quote until the end of
// its line.

import type { Node, Syntax } from './syntax.ts';

const string = (value: string): Node => ({ t: 'string', value });
const token = (regex: string): Node => ({ t: 'token', regex });
const symbol = (name: string): Node => ({ t: 'symbol', name });
const seq = (...of: Node[]): Node => ({ t: 'seq', of });
const choice = (...of: Node[]): Node => ({ t: 'choice', of });
const optional = (of: Node): Node => ({ t: 'optional', of });
const repeat1 = (of: Node): Node => ({ t: 'repeat1', of });
const right = (of: Node): Node => ({ t: 'right', of });
const field = (name: string, of: Node): Node => ({ t: 'field', name, of });

const text = repeat1(choice(symbol('string'), symbol('_braces'), symbol('_text')));

const rest: Node = { t: 'alias', of: symbol('_rest'), name: 'body' };

export const HOST_SYNTAX: Omit<Syntax, 'highlights'> = {
  extras: ['comment'],
  word: 'name',
  emptyStart: true,
  rules: new Map([
    ['file', repeat1(choice(symbol('use'), symbol('import'), symbol('block')))],
    [
      'use',
      seq(string('use'), field('module', symbol('string')), optional(seq(string('as'), field('alias', symbol('name'))))),
    ],
    ['import', seq(string('import'), field('path', symbol('string')))],
    ['block', seq(field('keyword', symbol('name')), optional(field('name', symbol('name'))), choice(symbol('body'), rest))],

    ['body', right(seq(string('{'), optional(symbol('content')), optional(string('}'))))],
    // `ui supper` alone on its line has the rest of the file.
    ['_rest', right(seq(token('\\n'), optional(symbol('content'))))],
    ['content', right(text)],
    ['_braces', right(seq(string('{'), optional(symbol('_inner')), optional(string('}'))))],
    ['_inner', right(text)],
    ['_text', choice(token('[^\\s{}"\\/]+'), string('/'), string('"'))],

    ['name', token('[\\p{L}_][\\p{L}0-9_]*')],
    ['string', token('"(?:\\\\[\\s\\S]|[^"\\\\\\n])*"')],
    ['comment', token('\\/\\/[^\\n]*')],
  ]),
};
