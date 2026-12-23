# Delight files and their output

## A Delight file

```delight
use "delight/api"              // binds the keyword `api`
use "delight/store" as data    // binds `data` instead of `store`
use "./flags"                  // a definition folder next to this file
import "../shared/users.delight"   // another Delight file

/// Documents the block.
api todos { ... }
data app { ... }
flags { ... }                  // a block may have no name
```

A file that is about one thing needs no braces around it. A block's name alone
on its line has the rest of the file:

```delight
use "./flags"

flags checkout

flag onePage: Bool = false
flag cartPreview: Int = 3
```

- `use "<module>"` loads a definition: `delight/<name>` from this
  repository's `dsl/`, anything else as a folder relative to the file. It
  binds the last path segment as a block keyword, or the name after `as`.
- `import "<file>"` reads another Delight file, relative to this one. Its
  blocks, and those of the files it imports, can be named here. Files may
  import each other in a circle. Each file has its own `use` lines.
- A block is `<keyword> [<name>] { <body> }`, or `<keyword> [<name>]` on a line of
  its own, which must be the last in its file. The body is parsed with the
  grammar of the module its keyword names; it may contain anything with
  balanced braces outside strings and comments. A `(keyword, name)` pair is
  declared once in a program.
- `//` starts a comment. `///` starts a doc comment for what follows.
- A name declared at the top of a block is visible to other blocks as
  `<keyword>.<block>.<name>`, such as `api.todos.Todo`, with the keyword of
  the file that declares it.

## Output

```json
{
  "delight": 2,
  "files": [
    { "file": "users.delight", "uses": [{ "keyword": "api", "module": "delight/api" }], "imports": [] },
    { "file": "app.delight", "uses": [{ "keyword": "api", "module": "delight/api" }], "imports": ["users.delight"] }
  ],
  "blocks": [
    {
      "keyword": "api", "module": "delight/api", "name": "todos",
      "file": "app.delight", "doc": "…", "ast": { … }
    }
  ],
  "diagnostics": [
    {
      "severity": "error",
      "code": "path-param",
      "message": "`{id}` needs `path id: Type`",
      "module": "delight/api",
      "file": "app.delight",
      "range": { "start": { "line": 9, "column": 21 }, "end": { "line": 9, "column": 34 } }
    }
  ]
}
```

- `delight` is the version of this format.
- `files` lists every file once, imported ones before those that import them;
  the compiled file is last. Names are relative to its folder.
- `blocks` are in the order of `files`, then of the source. Each `ast` is what its definition's mapping
  produced, described in the module's README; it is `null` when the body has
  a syntax error.
- In the ASTs of this repository's modules every key is always present:
  absent values are `null`, empty collections `[]` or `{}`, and defaults are
  written out.
- `diagnostics` are in the order of `files`, then by position. Lines and columns start at 1 and
  columns count characters. `module` is the definition that reported it, or
  `null` for the file itself. Codes are stable:

| Code | From | When |
|---|---|---|
| `syntax` | host or module | The text does not match the grammar; the message says what was expected. |
| `unknown-module` | host | A `use` names a definition that cannot be loaded. |
| `unknown-import` | host | An `import` names a file that cannot be read. |
| `duplicate-import` | host | A file is imported twice. |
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
delight format [--check] [<path>...]                 # lay out files, see formatting.md
delight verify [<path>...]                           # report every problem
delight generate [--yaml] [-o <file>] <file.delight> # the AST, to stdout without -o
delight generate -o <folder> <definition>...         # editor grammars, see highlighting.md
```

A path is a file or a folder, whose files and definitions are all taken; without
one it is this folder. `verify` takes files that do not import each other as
separate programs.

Diagnostics are also printed to stderr as `file:line:column: severity[code]:
message`. The exit code is 1 when there is an error and 2 on bad usage.

## The library

```ts
import { compile, toYaml } from 'delight';

const output = compile(source, { file: 'app.delight' });
```

`compile` takes an optional `load(id, fromDir)` to resolve modules another way
and `read(path)` to read imported files another way.
