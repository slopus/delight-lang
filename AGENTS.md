# Project Instructions

Every project requirement must be documented in `INPUTS.md`.

- Add each new requirement before implementing it.
- Keep requirements concise, numbered, and in the order received.
- Update an existing requirement only when the user clarifies or replaces it.
- Treat `INPUTS.md` as the source of truth for the project's intended behavior.

## Layout

- `src/`: the toolkit in TypeScript: host grammar (`host.ohm`), definition
  loader, lowering (the `ast` mapping language), checks, compile, CLI.
- `dsl/base/`: the grammar and mapping every DSL extends.
- `dsl/<module>/`: one definition per DSL: `<module>.ohm`, `dsl.yaml` and
  `README.md`, the module's spec.
- `examples/`: `.delight` files with their expected `.json` and `.yaml`;
  `examples/flags/` is a definition outside `dsl/`. `examples/tracker/` has a
  generator, the same service written by hand, and a comparison of the two:
  after a change to either, run `npm run examples`.
- `happy/`: Happy's API (`happy/api/`) and its desktop app's state
  (`happy/desktop/`), described with the DSLs. They must compile without
  diagnostics. `happy/sync/` is the desktop's sync as a reducer that runs: what
  is Happy's in Delight, and how it is done in `library/`. After a change to a program or the
  generator, run `npm run sync`. Its rules are found by
  simulation: also try `RUNS=20000 node --test happy/sync/test/simulation.test.ts`.
- `docs/`: the grammar decision, how to write definitions, the output format.

## Rules

- DSLs are data, never code. A DSL is a grammar, an `ast` mapping, `checks`
  and `highlight` in its folder. If a DSL needs something the mapping or check
  language cannot say, extend that language generically in `src/`, document
  it in `docs/definitions.md` and test it; never special-case one module.
- Specs stay shallow: a DSL says what, never how. No runtime, code generator
  or network client lives here, except the generator of an example and the one of
  `happy/sync/`, each in its folder.
- A DSL change updates its `README.md` (declarations, AST, diagnostics), the
  cases in `test/diagnostics.test.ts` and the examples in the same commit.
  Regenerate expected output with `npm run update-expect` and read the diff.
- `tree-sitter/` is generated; never edit it. Run `npm run generate` after
  changing a grammar, an `ast` mapping, a `highlight`, `src/host.ts` or `src/host.scm`.
  A change to `src/host.ohm` needs the same change in `src/host.ts`.
- `src/generator.wasm` is built from `generator/` with `npm run generator` (Rust
  with the `wasm32-unknown-unknown` target). Keep its tree-sitter version the
  same as `tree-sitter-cli`'s, which only the tests use.
- The toolkit starts no other program and reads its own files only through
  `src/assets.ts`, so the single binary has them. List a new one in
  `scripts/binary.ts`.
- `.delight` files are laid out by `npm run format`; `npm run check` fails when
  one is not.
- Every mistake a user can make is a diagnostic with a stable code and the
  right position, tested in `test/diagnostics.test.ts`. A broken definition is
  reported as a diagnostic, never thrown out of `compile`.
- TypeScript runs directly on Node 24 (type stripping): only erasable syntax,
  `.ts` in relative imports, `import type` for types.
- Run `npm run check` (typecheck and tests) before pushing.
