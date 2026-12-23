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
  `examples/flags/` is a definition outside `dsl/`.
- `docs/`: the grammar decision, how to write definitions, the output format.

## Rules

- DSLs are data, never code. A DSL is a grammar, an `ast` mapping and
  `checks` in its folder. If a DSL needs something the mapping or check
  language cannot say, extend that language generically in `src/`, document
  it in `docs/definitions.md` and test it; never special-case one module.
- Specs stay shallow: a DSL says what, never how. No runtime, code generator
  or network client lives here.
- A DSL change updates its `README.md` (declarations, AST, diagnostics), the
  cases in `test/diagnostics.test.ts` and the examples in the same commit.
  Regenerate expected output with `npm run update-expect` and read the diff.
- Every mistake a user can make is a diagnostic with a stable code and the
  right position, tested in `test/diagnostics.test.ts`. A broken definition is
  reported as a diagnostic, never thrown out of `compile`.
- TypeScript runs directly on Node 24 (type stripping): only erasable syntax,
  `.ts` in relative imports, `import type` for types.
- Run `npm run check` (typecheck and tests) before pushing.
