# Delight

Delight turns **DSL source plus DSL definitions into an AST**, as JSON or
YAML, so other languages never have to parse a DSL themselves. A Delight file
says which DSLs it uses; each one is a definition loaded at runtime: an
[Ohm](https://ohmjs.org/) grammar, a declarative mapping from the parse to an
AST, and declarative checks that report problems with their place in the
source.

Delight does not implement the DSLs. Each spec is shallow on purpose: it says
*what* an app declares, and whoever reads the AST turns it into generated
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
npm install
node src/cli.ts --yaml app.delight
```

## DSLs

| Module | What it declares |
|---|---|
| [`delight/store`](dsl/store/README.md) | UI state and sync: local state, data loaded when the app starts (eager), data synced when a screen opens or only on request (lazy), mutations and what they update, and what each screen needs. |
| [`delight/api`](dsl/api/README.md) | A JSON-over-HTTP API: types, enums, errors, endpoints and their documentation. |

A program can use its own DSLs too: `use "./flags"` loads the definition in
that folder ([examples/flags](examples/flags)).

## How it works

1. **Host parse.** `src/host.ohm` reads `use` lines and blocks; a block body
   is text with balanced braces.
2. **Load definitions.** Each `use` loads a folder with `dsl.yaml` and a
   grammar extending `dsl/base/base.ohm`.
3. **Parse and lower.** Each body is matched with its module's grammar and
   turned into AST by the module's `ast` mapping.
4. **Check and link.** The module's `checks` report duplicates, unresolved
   names, mismatches and rule violations; dotted names such as
   `api.todos.Todo` resolve across blocks.
5. **Output.** One document: the uses, each block's AST and every diagnostic.

- Why Ohm: [docs/grammar.md](docs/grammar.md)
- Writing a definition (grammar, mapping, checks): [docs/definitions.md](docs/definitions.md)
- Delight files and the output format: [docs/output.md](docs/output.md)

## Layout

```
src/             the toolkit: host grammar, loader, lowering, checks, CLI (TypeScript)
dsl/base/        the grammar and mapping every DSL extends
dsl/store/       delight/store: store.ohm, dsl.yaml, README.md (the spec)
dsl/api/         delight/api: api.ohm, dsl.yaml, README.md (the spec)
examples/        .delight files with their expected .json and .yaml
test/            diagnostics and example tests
```

## Working on it

Node 24 or later runs the TypeScript directly.

```sh
npm install
npm run check            # typecheck and tests
npm run update-expect    # rewrite the examples' expected output
```

Requirements are in [INPUTS.md](INPUTS.md).
