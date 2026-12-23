# Writing a DSL definition

A definition is a folder:

```
flags/
  dsl.yaml     the module's name, its grammar, its AST mapping and its checks
  flags.ohm    an Ohm grammar extending Base
  README.md    the spec: what each declaration means and the AST it lowers to
```

A Delight file uses it with `use "delight/<name>"` for a definition in this
repository's `dsl/`, or a folder path relative to the file (`use "./flags"`).
`examples/flags/` is a complete one.

```yaml
module: acme/flags          # its name in the output
description: Feature flags. # optional
grammar: flags.ohm          # one grammar, extending Base
start: Flags                # the rule a block body must match
ast: { ... }                # how rules become AST
checks: [ ... ]             # what to report beyond syntax
```

## Grammar

Write an [Ohm grammar](https://ohmjs.org/docs/syntax-reference) that extends
`Base` (`dsl/base/base.ohm`):

```ohm
Flags <: Base {
  Flags = Flag*
  Flag = kw<"flag"> ident ":" Type "=" literal Rollout?
  Rollout = "{" Rule* "}"
  Rule = kw<"when"> qualified "=" Value kw<"then"> literal
}
```

- **Uppercase** rules skip spaces and comments between their parts;
  **lowercase** rules match characters exactly.
- Base gives you: `ident`, `qualified` (`a.b.c`), `kw<"word">` (a keyword not
  followed by more name characters), `string`, `number`, `duration` (`30s`,
  `5m`, `1h`, `7d`, `250ms`), `boolean`, `nullLiteral`, `literal` (any of
  those), `Value` (literals, `[lists]`, `{objects}` and names), `Items<x>`
  (a comma list that may end with a comma), `Type` (`T`, `T?`, `[T]`,
  `T<A, B>`, `a.b.T`) and `Attribute` (`@name(args)`). Comments are `//`;
  `///` doc comments are comments too, read back with `$doc`.
- Put the options a declaration accepts into the grammar
  (`kw<"stale"> ":" duration`) rather than accepting any `key: value`: then a
  misspelled option or a value of the wrong form is a syntax error that lists
  what was expected.
- A block body is the text between the block's braces; the `start` rule must
  match all of it.

## AST mapping

`ast` maps a rule name, or `Rule_case` for a case of a rule with `-- case`
alternatives, to a **template**. Without a mapping:

| Node | Lowers to |
|---|---|
| a lowercase (lexical) rule | its source text |
| an uppercase rule with one non-literal child | that child (so `Decl = A \| B` passes through) |
| an uppercase rule with none | its source text |
| an uppercase rule with several | an array of them |
| `x*`, `x+` | an array |
| `x?` | the value, or `null` |
| `ListOf`, `NonemptyListOf` | an array of the elements |
| a literal (`"{"`) | its text |

Base's own mappings (`dsl/base/base.yaml`) turn strings, numbers, durations
(milliseconds) and booleans into JSON values, lists and objects into arrays
and objects, types into `{kind: named | list | optional, ...}` and attributes
into `{kind: attribute, name, args}`. A definition may override any of them.

### Templates

| Template | Value |
|---|---|
| `$0`, `$1`, ... | the AST of child *n*. Children are numbered in the order the rule lists them, literals and `x?`/`x*` included; a parenthesized group inside `?` or `*` contributes one child per element, and `~x` none. |
| `$text` | this node's source text |
| `$doc` | the `///` comment lines right before this node, or `null` |
| `$$text` | the literal string `$text` |
| any other string, number, boolean or `null` | itself |
| `[t1, t2]` | an array of templates |
| `{ key: t, ... }` | an object of templates |
| `{ $string: t }` | `t` (a quoted string) unescaped |
| `{ $number: t }`, `{ $bool: t }` | `t` as a number, a boolean |
| `{ $duration: t }` | `t` (`30s`) in milliseconds |
| `{ $object: t }` | `t`, a list of `{key, value}` objects, as one object; a repeated key is reported as `duplicate-key` |
| `{ $get: t, field: f }` | field `f` of the object `t`, or `null` |
| `{ $or: [t1, t2, ...] }` | the first that is not `null` |
| `{ $filter: t, kind: k }` | the items of the list `t` whose `kind` is `k`; with `field: f`, their field `f` |
| `{ $single: t, kind: k }` | the one item of `t` whose `kind` is `k`, or `default` (else `null`); more than one is reported as `duplicate`. Also takes `field`. |
| `{ $literal: v }` | `v` as written, such as a number that must not be read as a child |

Give every object that checks or consumers need to tell apart a `kind`.
Write defaults out (`{ $or: [{ $get: $6, field: persist }, false] }`), so
consumers never have to know them.

```yaml
ast:
  Flags: $0
  Flag: { kind: flag, name: $1, doc: $doc, type: $3, default: $5, rules: { $or: [$6, []] } }
  Rollout: $1
  Rule: { kind: rule, attribute: $1, equals: $3, value: $5 }
```

## Checks

Checks run on the AST, after lowering. Each one selects **nodes**, objects
with a `kind`, and reports a diagnostic at the node or one of its fields.
Every check accepts:

| Key | Meaning |
|---|---|
| `on` | the kinds it applies to (one or a list); all nodes when absent |
| `within` | only nodes inside a node of these kinds |
| `when`, `unless` | only nodes for which this [condition](#conditions) holds, or does not |
| `severity` | `error` (default) or `warning` |
| `code` | the diagnostic code; each check has a default |
| `message` | the message; `{path}` is the value at that path of the node, `{value}` the value checked, `{{` and `}}` are braces |

A **path** is `field`, `a.b`, `list[*]` (every item), `list[k=v]` (items
whose `k` is `v`), or `obj.@keys` (an object's keys).

### `unique`: names, and what they declare

```yaml
- unique: name           # the path of the name
  on: [eager, lazy]
  namespace: entries     # checks with the same namespace share names
  within: lazy           # names are unique per enclosing lazy, not per block
  declare: data          # declare a symbol of this kind for `ref`
  export: true           # top-level symbols are visible to other blocks (default)
```

Default code `duplicate`. The later one in the source is reported. A top-level
symbol `n` of block `b` with keyword `k` is visible elsewhere as `k.b.n`
(`k.n` for a block without a name).

### `ref`: names that must resolve

```yaml
- ref: name                # path of the name; a list path checks each item
  on: named
  to: [type, typeParam]    # kinds of symbol it may resolve to
  builtins: { String: 0, Map: 2 }   # names that always resolve, with their argument count
  arguments: { ref: "args[*]", decl: "params[*]", compare: count }
  target:                  # extra diagnostics depending on what it resolved to
    - when: { field: kind, equals: eager }
      severity: warning
      code: needs-eager
      message: "`{value}` is already loaded"
```

An undotted name resolves through the scopes of enclosing nodes (from
`unique ... within`), then the block. A dotted name resolves against every
block's exports. Codes: `unresolved`, `wrong-kind`, `arguments` (with
`compare: names`, the default, the sets of names must match; with `count`,
their number).

### `same`: two sets of names that must match

```yaml
- same:
    left: { field: path, regex: "\\{(\\w+)\\}" }   # group 1 of every match
    right: { field: "params[in=path].name" }
    missing: "`{{{value}}}` needs `path {value}: Type`"   # in left, not right
    extra: "the path has no `{{{value}}}`"                 # in right, not left
  on: endpoint
```

Default code `mismatch`.

### `assert`: a condition every node must meet

```yaml
- assert: { field: default, exists: true }
  on: state
  unless: { field: type.kind, equals: optional }
  at: name               # where to report; the node when absent
  code: state-default
  message: "state `{name}` needs a default"
```

Default code `assert`.

### `unused`: declarations nothing refers to

```yaml
- unused: name
  on: lazy
  by: { on: entry, within: screen }   # only references from these count
  severity: warning
```

Default code `unused`. Runs after every block is linked.

### Conditions

| Condition | Holds when |
|---|---|
| `{ field: p, exists: true }` | `p` has a value that is not `null` or `[]` (`false`: it has none) |
| `{ field: p, equals: v }` | `p` has values and each equals `v` |
| `{ field: p, in: [...] }` | ... each is one of these |
| `{ field: p, matches: "re" }` | ... each matches this regular expression |
| `{ field: p, min: a, max: b }` | ... each is a number in range |
| `{ field: p, rule: r }` | ... each was produced by grammar rule `r` |
| `{ all: [...] }`, `{ any: [...] }`, `{ not: c }` | combinations |

Without `field`, a condition tests the node itself.

## Errors in a definition

A definition that cannot be loaded (unreadable files, an invalid grammar, a
start rule or mapped rule the grammar lacks) is reported at the `use` line as
`unknown-module`, with the reason. A mapping that refers to a child a rule
does not have is reported at the block as `definition`.
