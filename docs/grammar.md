# Grammar definition: Ohm

Decision: every Delight grammar, the host language and each DSL, is an
[Ohm](https://ohmjs.org/) grammar, loaded by the toolkit at runtime. We pin
ohm-js 17.5.0.

## What we need

Delight takes **DSL source plus DSL definitions** and produces an **AST as JSON
or YAML**. Other languages read the AST and never parse a DSL themselves. So
the grammar library has to:

1. **Load grammars at runtime.** A definition is data in a folder (grammar,
   AST mapping, checks). Adding a DSL must not mean generating, compiling or
   rebuilding anything.
2. **Compose.** Every DSL shares the same comments, names, literals and types,
   and one file uses several DSLs.
3. **Keep grammar and meaning apart.** The grammar says what the syntax is; a
   separate, declarative mapping says what AST it becomes.
4. **Explain syntax errors** in terms a DSL user understands.
5. **Run anywhere** the toolkit might need to: CLI, editor, browser, mobile.

## Why Ohm

- **Grammars are text, loaded at runtime.** `ohm.grammar(source)` builds a
  parser from a `.ohm` file on the spot. There is no generator step.
- **Inheritance.** `Store <: Base { ... }` extends a grammar and may override
  or extend its rules (`:=`, `+=`). Every DSL extends `dsl/base/base.ohm`,
  which gives it comments, names, strings, numbers, durations, values, types
  and attributes. Grammars from different files share a namespace, so a DSL
  outside this repository extends Base the same way.
- **Semantics are separate by design.** An Ohm grammar has no actions; meaning
  is added afterwards through operations over the parse. We use that to apply
  a definition's declarative `ast` mapping (docs/definitions.md).
- **Errors.** A failed match gives the position and what was expected, using
  rule descriptions: `expected "}", "persist", "page", "key", "evict", "stale",
  or "sync"`. Writing the options of a declaration into its grammar makes most
  mistakes syntax errors with exactly that kind of message.
- **One file, no dependencies.** ohm-js ships as a single 95 KB
  `dist/ohm.min.js` with no dependencies. We checked that it runs in a bare
  JavaScript context with no Node APIs, so the toolkit could run in
  JavaScriptCore on iOS, Hermes or QuickJS on Android, a browser, Node, Bun or
  Deno.
- **PEG, with left recursion.** Ordered choice and unlimited lookahead make
  keyword-heavy DSLs easy to write; `Type = Type "?"` works as written.
- **Tooling for DSL authors.** The [Ohm editor](https://ohmjs.org/editor/)
  shows how a grammar matches an input, step by step.

## What it costs

- **The engine is JavaScript.** Fine for a toolkit whose output is JSON; no
  consumer needs it.
- **One syntax error per block.** PEG parsing stops at the rightmost failure.
  Other blocks are still parsed, and every check runs on every block that
  parsed.
- **Ordered choice.** The first alternative that matches wins, so order
  matters (`duration` before `number`), and a greedy optional can swallow a
  keyword (we guard with `~partKeyword`).
- **Keywords need care.** `kw<"lazy">` in Base matches a keyword that is not
  the start of a longer name.
- **Mappings refer to children by position** (`$3`), Ohm's own convention, so
  changing a rule means checking its mapping. The tests catch drift.

## What we passed over

| Option | Why not |
|---|---|
| tree-sitter | Built for editors. Every grammar must be generated into C and compiled before use, so definitions cannot be loaded at runtime; errors are recovered silently into the tree rather than reported. That is what an editor wants, so we generate tree-sitter grammars from the Ohm ones for highlighting ([highlighting.md](highlighting.md)). |
| ANTLR 4 | Good notation and many targets, but grammars are generated into code by a Java tool; its interpreter mode is tied to that tooling. No grammar inheritance. |
| Lark | Runtime grammars and tree shaping in the grammar, but Python only. |
| pest + pest_vm | Rust, and can load grammars at runtime, but no grammar inheritance and weaker error messages. |
| Lezer, Langium, Xtext | Lezer is generated ahead of time; Langium and Xtext are language workbenches that own the whole stack. |
| YAML / KDL as the only syntax | No grammar per DSL, so domain mistakes surface as generic data errors. |
