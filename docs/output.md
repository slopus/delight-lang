# Delight files and their output

## A Delight file

```delight
use "delight/api"              // binds the keyword `api`
use "delight/store" as data    // binds `data` instead of `store`
use "./flags"                  // a definition folder next to this file

/// Documents the block.
api todos { ... }
data app { ... }
flags { ... }                  // a block may have no name
```

- `use "<module>"` loads a definition: `delight/<name>` from this
  repository's `dsl/`, anything else as a folder relative to the file. It
  binds the last path segment as a block keyword, or the name after `as`.
- A block is `<keyword> [<name>] { <body> }`. The body is parsed with the
  grammar of the module its keyword names; it may contain anything with
  balanced braces outside strings and comments. A `(keyword, name)` pair is
  declared once.
- `//` starts a comment. `///` starts a doc comment for what follows.
- A name declared at the top of a block is visible to other blocks as
  `<keyword>.<block>.<name>`, such as `api.todos.Todo`, using the keywords of
  this file.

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
      "code": "path-param",
      "message": "`{id}` needs `path id: Type`",
      "module": "delight/api",
      "range": { "start": { "line": 9, "column": 21 }, "end": { "line": 9, "column": 34 } }
    }
  ]
}
```

- `delight` is the version of this format.
- `blocks` are in source order. Each `ast` is what its definition's mapping
  produced, described in the module's README; it is `null` when the body has
  a syntax error.
- In the ASTs of this repository's modules every key is always present:
  absent values are `null`, empty collections `[]` or `{}`, and defaults are
  written out.
- `diagnostics` are sorted by position. Lines and columns start at 1 and
  columns count characters. `module` is the definition that reported it, or
  `null` for the file itself. Codes are stable:

| Code | From | When |
|---|---|---|
| `syntax` | host or module | The text does not match the grammar; the message says what was expected. |
| `unknown-module` | host | A `use` names a definition that cannot be loaded. |
| `duplicate-use` | host | Two `use` lines bind the same keyword. |
| `unknown-keyword` | host | A block's keyword is not bound by a `use`. |
| `duplicate-block` | host | A `(keyword, name)` pair is declared twice. |
| `definition` | module | The definition's mapping or checks are broken. |
| `duplicate-key`, `duplicate` | module | From the mapping: a key or part is given twice. |
| anything else | module | From the definition's checks; each module's README lists its codes. |

The output is produced even when there are errors.

YAML output is the same document.

## The CLI

```sh
node src/cli.ts examples/todos/app.delight           # JSON
node src/cli.ts --yaml examples/todos/app.delight    # YAML
node src/cli.ts --check examples/todos/app.delight   # diagnostics only
```

Diagnostics are also printed to stderr as `file:line:column: severity[code]:
message`. The exit code is 1 when there is an error and 2 on bad usage.

## The library

```ts
import { compile, toYaml } from 'delight';

const output = compile(source, { file: 'app.delight' });
```

`compile` takes an optional `load(id, fromDir)` to resolve modules another way.
