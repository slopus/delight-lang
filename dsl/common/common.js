/**
 * Rules shared by every Delight grammar: comments, names, literals, values,
 * type expressions and attributes. A grammar spreads `common($)` into its
 * `rules` and lists `extras` and `word` the same way, so every DSL reads alike
 * and the toolkit lowers these nodes with one shared set of helpers.
 *
 * Keep this file free of anything but plain tree-sitter DSL calls: the
 * generated grammar.json and parser.c must stay portable to every binding.
 */

const extras = ($) => [/\s/, $.comment, $.doc_comment];

const word = ($) => $.identifier;

function commaSep(rule) {
  return optional(seq(rule, repeat(seq(',', rule)), optional(',')));
}

function common() {
  return {
    // `//` comments are dropped; `///` doc comments document the declaration
    // that follows them and end up in the AST as `doc`.
    comment: (_) => token(seq('//', /[^\n]*/)),
    doc_comment: (_) => token(prec(1, seq('///', /[^\n]*/))),

    identifier: (_) => /[A-Za-z_][A-Za-z0-9_]*/,
    // `api.todos.Todo`: a name that may point into another block.
    qualified_name: ($) =>
      prec.right(seq($.identifier, repeat(seq('.', $.identifier)))),

    string: (_) =>
      token(seq('"', repeat(choice(/[^"\\\n]+/, /\\./)), '"')),
    number: (_) => token(seq(optional('-'), /\d+/, optional(seq('.', /\d+/)))),
    // 250ms, 30s, 5m, 1h, 7d
    duration: (_) => token(seq(/\d+/, choice('ms', 's', 'm', 'h', 'd'))),
    boolean: (_) => choice('true', 'false'),
    null: (_) => 'null',

    value: ($) =>
      choice(
        $.string,
        $.duration,
        $.number,
        $.boolean,
        $.null,
        $.list_value,
        $.object_value,
        $.qualified_name,
      ),
    list_value: ($) => seq('[', commaSep($.value), ']'),
    object_value: ($) => seq('{', commaSep($.object_entry), '}'),
    object_entry: ($) =>
      seq(field('key', choice($.identifier, $.string)), ':', field('value', $.value)),

    // String, [Todo], Todo?, Page<Todo>, Map<String, Int>, api.todos.Todo
    type: ($) => choice($.optional_type, $.list_type, $.named_type),
    optional_type: ($) => seq(field('inner', choice($.list_type, $.named_type)), '?'),
    list_type: ($) => seq('[', field('element', $.type), ']'),
    named_type: ($) =>
      prec.right(
        seq(
          field('name', $.qualified_name),
          optional(seq('<', commaSep(field('argument', $.type)), '>')),
        ),
      ),

    // @max(200), @format("ulid"), @deprecated
    attribute: ($) =>
      seq(
        '@',
        field('name', $.identifier),
        optional(seq('(', commaSep(field('argument', $.value)), ')')),
      ),
  };
}

module.exports = { common, commaSep, extras, word };
