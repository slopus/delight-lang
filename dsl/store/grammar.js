/**
 * delight/store: the app's data and when it is loaded.
 *
 *   state   local UI state, never synced
 *   eager   loaded when the app starts
 *   lazy    loaded when a screen that needs it opens, or only on request
 *   mutation  a change sent to the API, and what it updates or invalidates
 *   screen  what a screen needs before it shows and what it prefetches
 *
 * See README.md for the meaning of every option and the AST it lowers to.
 */

const { common, commaSep, extras, word } = require('../common/common.js');

module.exports = grammar({
  name: 'delight_store',

  extras,
  word,

  rules: {
    source_file: ($) => repeat($._item),

    _item: ($) => choice($.state, $.eager, $.lazy, $.mutation, $.screen),

    state: ($) =>
      seq(
        'state',
        field('name', $.identifier),
        ':',
        field('type', $.type),
        optional(seq('=', field('default', $._expression))),
        optional(field('options', $.options)),
      ),

    eager: ($) =>
      seq(
        'eager',
        field('name', $.identifier),
        ':',
        field('type', $.type),
        'from',
        field('source', $.call),
        optional(field('options', $.options)),
      ),

    lazy: ($) =>
      seq(
        'lazy',
        field('name', $.identifier),
        optional(field('parameters', $.parameters)),
        ':',
        field('type', $.type),
        'from',
        field('source', $.call),
        optional(field('options', $.options)),
      ),

    mutation: ($) =>
      seq(
        'mutation',
        field('name', $.identifier),
        optional(field('parameters', $.parameters)),
        'via',
        field('target', $.call),
        optional(field('options', $.options)),
      ),

    screen: ($) =>
      seq(
        'screen',
        field('name', $.identifier),
        optional(field('parameters', $.parameters)),
        optional(field('options', $.options)),
      ),

    parameters: ($) => seq('(', commaSep($.parameter), ')'),
    parameter: ($) =>
      seq(field('name', $.identifier), ':', field('type', $.type)),

    // `api.todos.get(id: id)` or just `todos`
    call: ($) =>
      prec.right(
        seq(field('callee', $.qualified_name), optional(field('arguments', $.arguments))),
      ),
    arguments: ($) => seq('(', commaSep($.argument), ')'),
    argument: ($) =>
      seq(
        optional(seq(field('name', $.identifier), ':')),
        field('value', $._expression),
      ),

    // A bare name is a call without arguments, so it lowers as a reference.
    _expression: ($) =>
      choice(
        $.call,
        $.string,
        $.duration,
        $.number,
        $.boolean,
        $.null,
        $.list,
        $.object,
      ),
    list: ($) => seq('[', commaSep($._expression), ']'),
    object: ($) => seq('{', commaSep($.entry), '}'),
    entry: ($) =>
      seq(field('key', choice($.identifier, $.string)), ':', field('value', $._expression)),

    // `{ stale: 5m, key: id }`: the keys a declaration accepts are listed in
    // README.md and checked when lowering, not by the grammar.
    options: ($) => seq('{', repeat(seq($.option, optional(','))), '}'),
    option: ($) => seq(field('key', $.identifier), ':', field('value', $._expression)),

    ...common(),
  },
});
