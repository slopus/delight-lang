# Delight

Delight is a set of small DSL specifications and a toolkit to build more. A
Delight file says which DSL modules it uses and declares things in them; the
toolkit parses every block with its module's grammar, lowers it to an AST,
reports problems, and prints the whole file as **JSON or YAML**.

Delight does not implement the DSLs. Each spec is shallow on purpose: it says
*what* an app declares, and an implementor turns that output into generated
code, a runtime or a server for their own platform.

```delight
use "delight/api"
use "delight/store"

api todos {
  base: "/v1"

  /// A thing to do.
  type Todo { id: String, title: String, done: Bool = false }

  endpoint list: GET "/todos" { returns [Todo] }
  endpoint get: GET "/todos/{id}" { path id: String  returns Todo }
}

store app {
  lazy todos: [api.todos.Todo] from api.todos.list { key: id, stale: 30s }
  lazy todo(id: String): api.todos.Todo from api.todos.get(id)

  screen TodoList { needs: todos }
  screen TodoDetail(id: String) { needs: todo(id), prefetch: todos }
}
```

```sh
cargo run -p delight -- --yaml app.delight
```

## Modules

| Module | What it declares |
|---|---|
| [`delight/store`](dsl/store/README.md) | The app's data: local state, data loaded when the app starts (eager), data synced when a screen opens or only on request (lazy), mutations and what they invalidate, and what each screen needs. |
| [`delight/api`](dsl/api/README.md) | A JSON-over-HTTP API: types, enums, errors, endpoints and their documentation. |

## How it works

- **Grammars are [tree-sitter](https://tree-sitter.github.io/).** Each one is
  generated into a dependency-free C parser and a JSON grammar, usable from
  Rust, Swift, Kotlin, TypeScript, Go, Python and wasm, with error recovery and
  editor highlighting. Why: [docs/grammar.md](docs/grammar.md).
- **One grammar per module.** The host grammar (`dsl/host`) reads only `use`
  lines and blocks; each block body is parsed again with its module's grammar
  over its own byte range, so positions stay file positions.
- **Lowering.** Each module turns its parse tree into an AST and diagnostics,
  and exports names other blocks may use (`api.todos.Todo`). The toolkit links
  those names across blocks.
- **Output.** One JSON document: the uses, every block's AST and the sorted
  diagnostics with stable codes. Contract: [docs/toolkit.md](docs/toolkit.md).

## Layout

```
dsl/common/      shared grammar rules: comments, names, literals, types, attributes
dsl/host/        the host language: `use` and blocks
dsl/store/       delight/store: grammar.js, generated src/, queries, tests, spec
dsl/api/         delight/api: grammar.js, generated src/, queries, tests, spec
toolkit/         the reference toolkit and CLI (Rust)
examples/todos/  a todo app's API and store, with its JSON and YAML output
```

## Working on it

```sh
cargo test --workspace                       # toolkit, diagnostics, examples
UPDATE_EXPECT=1 cargo test --workspace       # rewrite examples' expected output
cd dsl && npm install && npm run generate && npm test   # after changing a grammar.js
```

Requirements are in [INPUTS.md](INPUTS.md).
