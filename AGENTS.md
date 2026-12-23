# Project Instructions

Every project requirement must be documented in `INPUTS.md`.

- Add each new requirement before implementing it.
- Keep requirements concise, numbered, and in the order received.
- Update an existing requirement only when the user clarifies or replaces it.
- Treat `INPUTS.md` as the source of truth for the project's intended behavior.

## Layout

- `dsl/<module>/`: one folder per grammar: `grammar.js`, the generated `src/`
  (committed), `queries/`, `test/corpus/` and `README.md`, the module's spec.
  `dsl/host/` is the host language, `dsl/common/common.js` the shared rules.
- `toolkit/`: the reference toolkit in Rust: host parsing, one lowering per
  module in `toolkit/src/modules/`, linking, JSON and YAML output.
- `examples/`: `.delight` files with their expected `.json` and `.yaml`.
- `docs/`: the grammar decision and the toolkit contract.

## Rules

- Specs stay shallow: a DSL says what, never how. No runtime, code generator or
  network client lives here.
- Grammars use plain tree-sitter rules only: no external scanners, so
  `grammar.json` and `parser.c` stay portable to every binding and to wasm.
  Give every child the lowering reads a field name.
- A grammar change runs `npm run generate` and `npm test` in `dsl/`
  (tree-sitter-cli 0.27.3) and commits the regenerated `src/`.
- A DSL change updates its `README.md`, its corpus tests, its lowering, the
  diagnostics tests in `toolkit/tests/` and the examples in the same commit.
  Regenerate expected example output with `UPDATE_EXPECT=1 cargo test`.
- Every mistake a user can make is a diagnostic with a stable code, tested in
  `toolkit/tests/diagnostics.rs`. Lowering never panics on a broken tree.
- No `unsafe` in the toolkit (`#![forbid(unsafe_code)]`). The only exception is
  `dsl/lib.rs`, the C boundary to the generated parsers, where each `unsafe`
  says why it is sound.
- Run `cargo fmt --all`, `cargo clippy --workspace --all-targets` and
  `cargo test --workspace` before pushing.
- Rust work runs on the Linux computers.
