/**
 * delight/api: a typical JSON-over-HTTP API, its documentation and its types.
 *
 *   base: "/v1"                     settings of the whole API
 *   type Todo { id: TodoId ... }    an object type, or `type Id = String`
 *   enum Priority { low, high }     a set of strings
 *   error NotFound 404 { ... }      an error response with its status
 *   endpoint list: GET "/todos" { query limit: Int = 50  returns [Todo] }
 *
 * `///` comments document the declaration, field or parameter that follows.
 * See README.md for the meaning of every part and the AST it lowers to.
 */

const { common, commaSep, extras, word } = require('../common/common.js');

module.exports = grammar({
  name: 'delight_api',

  extras,
  word,

  rules: {
    source_file: ($) => repeat($._item),

    _item: ($) =>
      choice($.setting, $.type_declaration, $.enum_declaration, $.error_declaration, $.endpoint),

    // `base: "/v1"`, `auth: bearer`, `version: "1.2.0"`
    setting: ($) => seq(field('key', $.identifier), ':', field('value', $.value)),

    type_declaration: ($) =>
      seq(
        'type',
        field('name', $.identifier),
        optional(field('parameters', $.type_parameters)),
        choice(
          seq('=', field('alias', $.type), repeat(field('attribute', $.attribute))),
          field('fields', $.fields),
        ),
      ),
    type_parameters: ($) => seq('<', commaSep($.identifier), '>'),

    fields: ($) => seq('{', repeat(seq($.field, optional(','))), '}'),
    field: ($) =>
      seq(
        field('name', $.identifier),
        ':',
        field('type', $.type),
        repeat(field('attribute', $.attribute)),
        optional(seq('=', field('default', $.value))),
      ),

    enum_declaration: ($) =>
      seq('enum', field('name', $.identifier), '{', commaSep($.enum_member), '}'),
    // `high` or `high = "HIGH"` when the wire value differs.
    enum_member: ($) =>
      seq(field('name', $.identifier), optional(seq('=', field('value', $.string)))),

    error_declaration: ($) =>
      seq(
        'error',
        field('name', $.identifier),
        field('status', $.number),
        optional(field('fields', $.fields)),
      ),

    endpoint: ($) =>
      seq(
        'endpoint',
        field('name', $.identifier),
        ':',
        field('method', $.method),
        field('path', $.string),
        '{',
        repeat($._endpoint_part),
        '}',
      ),
    method: (_) => choice('GET', 'POST', 'PUT', 'PATCH', 'DELETE'),

    _endpoint_part: ($) => choice($.parameter, $.body, $.returns, $.errors, $.setting),

    parameter: ($) =>
      seq(
        field('location', choice('path', 'query', 'header')),
        field('name', $.identifier),
        ':',
        field('type', $.type),
        repeat(field('attribute', $.attribute)),
        optional(seq('=', field('default', $.value))),
      ),
    body: ($) => seq('body', field('type', $.type)),
    // `returns Todo`, `returns 201 Todo`, `returns 204`
    returns: ($) =>
      prec.right(
        seq(
          'returns',
          choice(
            seq(field('status', $.number), optional(field('type', $.type))),
            field('type', $.type),
          ),
        ),
      ),
    errors: ($) =>
      prec.right(seq('errors', $.qualified_name, repeat(seq(',', $.qualified_name)))),

    ...common(),
  },
});
