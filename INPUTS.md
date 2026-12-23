# Inputs

Requirements in the order they were given. This file is the source of truth for
what Delight is meant to be.

The repository was reset on 2026-12-23. Requirements of earlier iterations (an
ahead-of-time compiled UI language with its own renderer) no longer apply; they
are in the git history.

## Goal

1. Delight is a series of DSL specifications and a toolkit to build new DSLs. It does not implement the DSLs: each spec is shallow on purpose, and it is up to an implementor to turn definitions into an implementation (generated code, a runtime, a server).
2. A Delight program declares the modules it imports. Each module is a grammar plus a converter from the parse tree to an AST. The converter reports problems (diagnostics) with their place in the source.
3. The output of a program is always JSON or YAML.
4. First and foremost, pick a good and portable grammar definition language or library. Decision: Ohm, see [docs/grammar.md](docs/grammar.md).
5. Delight takes DSL source plus DSL definitions and produces the AST, so other languages never parse a DSL directly. DSL definitions are data loaded at runtime (grammar, AST mapping, checks), not code compiled into the toolkit. See [docs/definitions.md](docs/definitions.md).
6. The toolkit is a TypeScript project.

## First DSLs: UI state management and network sync

7. The store DSL (`delight/store`) defines the app's data store: which data is eager (loaded when the app starts) and which is lazy, synced when a screen opens or not synced automatically. See [dsl/store/README.md](dsl/store/README.md).
8. The API DSL (`delight/api`) defines a typical JSON-based API, with documentation and type definitions. See [dsl/api/README.md](dsl/api/README.md).
