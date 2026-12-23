# The toolkit

A Delight file is compiled in four steps:

1. **Host parse.** `dsl/host/grammar.js` reads `use` lines and blocks. A block
   body is only a balanced token tree at this point.
2. **Module parse.** Each block's keyword names a module. Its body is parsed
   with that module's grammar over the body's byte range only.
3. **Lowering.** The module's converter turns the body's parse tree into the
   block's AST, reports diagnostics and exports the names other blocks may use.
4. **Linking.** Dotted names that point into other blocks (`api.todos.Todo`)
   are checked against what those blocks export.

The result is one JSON document (or the same as YAML). The reference toolkit
is the Rust crate in `toolkit/`; the contract below is what another
implementation must reproduce.

## The host language

```delight
use "delight/api"              // binds the keyword `api`
use "delight/store" as data    // binds `data` instead of `store`

/// Documents the block.
api todos { ... }
data app { ... }
store { ... }                  // a block may have no name
```

- `use "<module>"` binds the last path segment as the block keyword;
  `as <name>` binds another one. Two uses may not bind the same keyword.
- A block is `<keyword> [<name>] { <body> }`. A `(keyword, name)` pair is
  declared once.
- `//` comments are dropped. `///` doc comments document what follows: a block,
  or a declaration, field or parameter inside one.

## Shared syntax

`dsl/common/common.js` gives every module the same pieces, lowered the same
way:

| Syntax | Lowers to |
|---|---|
| `"text"` with `\"`, `\\`, `\n`, `\t` | a string |
| `42`, `-1.5` | a number |
| `250ms`, `30s`, `5m`, `1h`, `7d` | milliseconds where a module expects a duration |
| `true`, `false`, `null` | themselves |
| `[a, b]`, `{ key: value }` | an array, an object |
| `String`, `Todo?`, `[Todo]`, `Page<Todo>` | `{"name": "String"}`, `{"optional": T}`, `{"list": T}`, `{"name": "Page", "args": [T]}` |
| `@max(200)` | `{"name": "max", "args": [200]}` |

Built-in types: `String`, `Int`, `Float`, `Bool`, `Date`, `Timestamp`, `Json`
and `Map<K, V>`. Any other undotted type name must be declared in the block.

## Names across blocks

A block exports names under `<keyword>.<block>.<name>` (or `<keyword>.<name>`
when it has no name). Exports have a kind, such as `type`, `endpoint`,
`error`, `state`, `data`, `mutation` or `screen`. A dotted name in a block is
a reference: it must resolve to an export of an expected kind, or linking
reports `link.unresolved` or `link.kind`. References use the keywords of the
file they are in, so `use "delight/api" as http` makes them `http.todos.Todo`.

## Output

```json
{
  "delight": 1,
  "uses": [{ "keyword": "api", "module": "delight/api" }],
  "blocks": [
    { "keyword": "api", "module": "delight/api", "name": "todos", "doc": "…", "ast": { … } }
  ],
  "diagnostics": [
    {
      "severity": "error",
      "code": "api.path-param",
      "message": "`{id}` needs `path id: Type`",
      "range": { "start": { "line": 9, "column": 21 }, "end": { "line": 9, "column": 34 } }
    }
  ]
}
```

- `delight` is the version of this format.
- `blocks` are in source order; each `ast` is described by its module's
  README.
- Absent optional values are `null` and empty collections are `[]` or `{}`;
  keys are always present, so consumers never test for missing keys.
- `diagnostics` are sorted by position. Lines and columns start at 1, and
  columns count characters. `severity` is `error` or `warning`. Codes are
  stable: `syntax.*`, `host.*`, `link.*`, `type.*`, `attribute.*`, and one
  prefix per module (`store.*`, `api.*`).
- The output is produced even when there are errors; the CLI then exits 1.

YAML output is the same document. Strings YAML could misread (`"1.0.0"`,
`"yes"`, anything with `:` or `#`) are written as JSON strings.

## The CLI

```sh
cargo run -p delight -- examples/todos/app.delight          # JSON
cargo run -p delight -- --yaml examples/todos/app.delight   # YAML
cargo run -p delight -- --check examples/todos/app.delight  # diagnostics only
```

Diagnostics are also printed to stderr as `file:line:column: severity[code]: message`.

## Adding a module

1. **Spec.** Write `dsl/<module>/README.md`: what each declaration means, the
   options it accepts, the AST it lowers to and the diagnostics it reports.
   Keep it shallow: say what is declared, not how it is implemented.
2. **Grammar.** Write `dsl/<module>/grammar.js`. Spread `common()` into its
   rules and use the shared `extras` and `word`. Give every child the lowering
   reads a field name. No external scanner. Add `tree-sitter.json`,
   `queries/highlights.scm` and corpus tests, add the folder to the scripts in
   `dsl/package.json` and to `GRAMMARS` in `dsl/build.rs`, then
   `npm run generate && npm test` in `dsl/`.
3. **Binding.** Add the language constructor to `dsl/lib.rs`.
4. **Lowering.** Implement `delight::Module` in `toolkit/src/modules/` and add
   it to `builtin()`. `Cx` gives the shared helpers: `doc`, `string`, `value`,
   `ty`, `attributes`, `duration_ms`, `error`, `warning`, `export` and
   `reference`. Lowering must accept any tree, including one with errors.
5. **Tests.** Add cases to `toolkit/tests/diagnostics.rs` and an example to
   `examples/`.

Modules can also live outside this repository: `compile` takes any list of
`Module`s.
