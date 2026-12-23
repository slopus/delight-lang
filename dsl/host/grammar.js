/**
 * The host language. A Delight file only says which DSL modules it uses and
 * holds one block per declaration:
 *
 *   use "delight/api"
 *   use "delight/store" as store
 *
 *   api todos { ... }
 *   store app { ... }
 *
 * A block's body is a balanced token tree here; the toolkit parses it again
 * with the grammar of the module the block's keyword names, over the body's
 * byte range, so every position stays a position in this file.
 */

const { extras } = require('../common/common.js');

module.exports = grammar({
  name: 'delight',

  extras,

  rules: {
    source_file: ($) => repeat(choice($.use, $.block)),

    // `use "delight/store"` binds `store`, the last path segment;
    // `as name` binds another keyword.
    use: ($) =>
      seq(
        'use',
        field('module', $.string),
        optional(seq('as', field('alias', $.identifier))),
      ),

    block: ($) =>
      seq(
        field('keyword', $.identifier),
        optional(field('name', $.identifier)),
        field('body', $.body),
      ),

    body: ($) => seq('{', repeat($._tree), '}'),
    _tree: ($) => choice($.raw, $.string, $.group),
    group: ($) => seq('{', repeat($._tree), '}'),
    raw: (_) => token(choice(/[^{}"\s/]+/, '/')),

    identifier: (_) => /[A-Za-z_][A-Za-z0-9_]*/,
    string: (_) => token(seq('"', repeat(choice(/[^"\\\n]+/, /\\./)), '"')),
    comment: (_) => token(seq('//', /[^\n]*/)),
    doc_comment: (_) => token(prec(1, seq('///', /[^\n]*/))),
  },
});
