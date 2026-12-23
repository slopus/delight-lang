# Highlighting

Every definition says how its code is coloured. From that and its Ohm grammar
the toolkit generates a [tree-sitter](https://tree-sitter.github.io/) grammar
and highlight queries, which editors such as Neovim, Helix and Zed use.

Ohm stays the grammar you write and the one that makes the AST. The generated
grammar is only for editors: it recovers from errors while code is typed, and
nothing in the output comes from it.

```sh
delight generate -o editor delight/api ./flags    # any DSLs, into editor/
npm run generate                                  # this repository's, into tree-sitter/
```

```
tree-sitter/
  tree-sitter.json      lists the grammars
  delight/              Delight files: `use`, `import` and blocks
    queries/injections.scm    gives each block to its module's grammar
  delight_api/          grammar.js, src/parser.c, queries/highlights.scm
  delight_store/
```

tree-sitter's own generator makes `parser.c`. It is compiled to WebAssembly and
runs inside the toolkit, so neither Node, Rust nor the tree-sitter program has to
be installed. `node-types.json`, which only language bindings use, is left out;
`tree-sitter generate` in a grammar's folder adds it.

## `highlight` in dsl.yaml

```yaml
highlight:
  Setting: { $0: property }          # child 0 of the rule Setting
  Endpoint: { $1: function }
  method: constant.builtin           # everything the rule matches
  TypeTerm_named:
    $0:                              # the first that fits wins
      - { in: [String, Int], as: type.builtin }
      - { matches: "^[A-Z_]+$", as: constant }
      - type
```

Children are numbered as in the `ast` mapping.

- **Names need a colour.** A rule that uses `ident`, `qualified` or another
  rule that is only text must colour it, or the definition does not load and
  the message says what to add. A choice of rules such as `Value` may colour
  its names once, as `$0`, for every rule that uses it.
- **The rest is automatic.** Keywords are `keyword`, brackets
  `punctuation.bracket`, `, . : ;` `punctuation.delimiter` and other symbols
  `operator`. Give a keyword another colour by its child:
  `LazyOption_stale: { $0: property }`.
- **Base has its own**, for comments, literals, types, fields and attributes
  (`dsl/base/base.yaml`). A definition may override them.

Colours are the common capture names of tree-sitter editors: `attribute`,
`boolean`, `comment`, `comment.documentation`, `constant`, `constant.builtin`,
`constructor`, `function`, `function.builtin`, `function.method`, `keyword`,
`keyword.import`, `label`, `module`, `number`, `operator`, `property`,
`punctuation.bracket`, `punctuation.delimiter`, `string`, `string.escape`,
`string.special`, `tag`, `type`, `type.builtin`, `type.definition`, `variable`,
`variable.builtin`, `variable.member` and `variable.parameter`.

## From Ohm to tree-sitter

| Ohm | tree-sitter |
|---|---|
| `TypeDecl_alias` | the node `type_decl_alias` |
| a rule that is only a choice of others, such as `Decl` | hidden: its alternatives show |
| a child the `ast` mapping gives a key, such as `name: $1` | the field `name` |
| `kw<"lazy">` | the keyword `"lazy"`, told apart from names |
| a lowercase rule | one token; one made of names, such as `qualified`, is a node of `name`s |
| `space += comment` | allowed anywhere |
| `~x` and `&x` | left out |

Ohm takes the first alternative that matches. Where tree-sitter cannot decide
by the next token it tries both, and Ohm's order settles it if both fit; the
generator finds those places itself.

Some Ohm grammars cannot be converted. The definition then does not load, or
`delight generate` and `delight verify` fail, with the reason: a lexical rule that contains
itself, or `~x any` where `x` is more than one character.

## What it does not do

- A block is coloured by its keyword's usual module. After
  `use "delight/store" as data`, `data` blocks have no colours inside, because
  a query cannot follow the `use` line.
- Leaving out `~x` makes the generated grammar accept a little more than Ohm.
  Diagnostics come from the toolkit, never from an editor's tree.
- Where a grammar allows both a keyword and a name of several words, an editor
  may see the name. In `examples/machine`, the `success` of `on success` gets the
  colour of an event.
- It makes grammars, not editor plugins: point an editor at the folders in
  `tree-sitter/`.

## Tests

`test/tree-sitter.test.ts` parses real specs with both grammars and compares
every node and its place, checks that no text is left without a colour, that
tree-sitter's own program makes the same `parser.c` from `grammar.js`, and that `tree-sitter/` is up to date. It takes a sample of `happy/`;
`ALL_HAPPY=1` takes all of it, in a minute and a half.
