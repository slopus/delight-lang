# Grammar definition: tree-sitter

Decision: every Delight grammar, the host language and each DSL module, is a
[tree-sitter](https://tree-sitter.github.io/) grammar. We pin tree-sitter-cli
0.27.3, which writes parsers for language ABI 15.

## What we needed

1. **Portable.** A DSL is only a spec here; implementors read it from Swift,
   Kotlin, TypeScript, Rust, Go or Python. The grammar has to run in all of
   them, and on the web, without each one rewriting it.
2. **Errors, not failure.** The converter to AST reports problems, so the
   parser must return a tree for broken input, with the broken parts marked,
   instead of stopping at the first error.
3. **Embedding.** A file uses several DSLs. Each block is parsed by the grammar
   of the module it names, and its positions must still be file positions.
4. **Editors.** Highlighting and structure in common editors for free.
5. **Shallow.** The grammar says what the syntax is; meaning lives in the
   converter. We don't want a workbench that owns both.

## How tree-sitter meets them

- **Portable by construction.** `grammar.js` is generated once into
  `src/grammar.json` (plain JSON, the grammar itself) and `src/parser.c` (one
  dependency-free C11 file). Official bindings load that parser from Rust,
  Swift, Go, Python, Node, Java and Kotlin; `web-tree-sitter` runs it as wasm
  in browsers. Implementors need neither Node nor our code: they compile
  `parser.c` or read `grammar.json`.
- **Error recovery.** Parsing never fails: the tree marks unexpected text as
  `ERROR` nodes and inserted tokens as `MISSING` nodes, and everything else
  still has its normal shape. The toolkit turns these into `syntax.*`
  diagnostics and lowers the rest.
- **Embedding is built in.** A parser can be limited to *included ranges* of a
  file. The host grammar only reads `use` lines and blocks with balanced
  braces; the toolkit parses each block body again with its module's grammar,
  over just that byte range, so every node position is already a file
  position. Editors do the same through `queries/injections.scm`.
- **Editors.** `queries/highlights.scm` is what Neovim, Helix, Zed, Emacs and
  GitHub use for highlighting.
- **Concrete trees, no semantic actions.** A tree-sitter grammar cannot compute
  anything, which is exactly the split we want: grammar in `dsl/<module>/`,
  converter in the toolkit (or in each implementor's own code).
- **Tests.** `test/corpus/*.txt` pairs inputs with expected trees, run by
  `tree-sitter test`.

## What it costs, and the rules that follow

- **Generating needs Node.js and the CLI.** Only for grammar authors; the
  generated `src/` is committed, so nobody else needs them.
- **Indentation needs an external scanner,** hand-written C that some bindings
  and wasm builds handle badly. We write no external scanners, so blocks use
  braces, not indentation.
- **Conflicts.** It is a GLR parser generator; ambiguous rules need `prec` or a
  declared conflict, which `tree-sitter generate` reports.
- **Fields over positions.** Lowering reads children by field name
  (`name`, `type`, `options`), never by index, so a grammar can grow without
  breaking converters.
- **One shared prelude.** `dsl/common/common.js` holds the comments, names,
  literals, types and attributes every DSL uses, so all DSLs read alike and
  the toolkit lowers those nodes once.

## What we passed over

| Option | Why not |
|---|---|
| ANTLR 4 (`.g4`) | Good grammar notation and many targets (Java, C#, Python, JS/TS, Go, C++, Swift, Dart, PHP), but no maintained Rust target, a separate runtime per target with its own behavior, a Java tool to generate, and no editor highlighting story. Embedding needs lexer modes per DSL. |
| PEG libraries (pest, peggy, LPeg, Ohm) | Each is tied to one host language, so every implementor would port the grammar. Ohm's split of grammar and semantics is the closest in spirit, but it is JavaScript only. |
| Lezer | Incremental and well made, but JavaScript only (CodeMirror). |
| EBNF / W3C notation | A notation, not a parser: no tooling, no error recovery. |
| Langium, Xtext, MPS | Language workbenches that own grammar, scoping and codegen in one TypeScript or Java stack; heavy and not portable. |
| KDL, YAML or TOML as the only syntax | Portable and free to parse, but then a module cannot have a grammar at all, and domain mistakes surface as generic data errors. We may still accept one of them as an alternative input format later. |
