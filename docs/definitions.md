# Writing a DSL definition

A definition is a folder:

```
flags/
  dsl.yaml     the module's name, its grammar, its AST mapping, its checks and its colours
  flags.ohm    an Ohm grammar extending Base
  README.md    the spec: what each declaration means and the AST it lowers to (for people; not read)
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
highlight: { ... }          # which colour its names get; required, see highlighting.md
format: { ... }             # spaces around its own symbols, see formatting.md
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
  (a comma list that may end with a comma), `Opt<x>` (an item in braces with
  an optional comma after it), `Type` (`T`, `T?`, `[T]`, `T<A, B>`, `a.b.T`,
  `A | B`, `{ a: A, b?: B }`, a literal such as `"open"`, or `null`),
  `Attribute` (`@name(args)`), and `TypeDecl` and `EnumDecl`, for a DSL whose
  blocks may declare types. Comments are `//`;
  `///` doc comments are comments too, read back with `$doc`.
- Put the options a declaration accepts into the grammar
  (`kw<"stale"> ":" duration`) rather than accepting any `key: value`: then a
  misspelled option or a value of the wrong form is a syntax error that lists
  what was expected.
- For names of several words, such as `the big storm`, write your own rule. List every
  keyword that can follow such a name on the same line, or the name would swallow it:

  ```ohm
  phrase (a name) = word (" " word)*
  word = ~reserved name
  reserved = kw<"at"> | kw<"over">
  ```

  A reserved word can then not be part of any name, so keep the list short. The text in
  brackets, `(a name)`, is what syntax errors call the rule: `expected a name`.
- `duration` is `30s`. For durations in words, write a rule such as
  `time (a time) = digit+ " " ("second" | "minute" | "hour") "s"? ~alnum`; `$duration` reads both.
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
and objects, types into `{kind: named | list | nullable | union | object | literal, ...}`,
attributes into `{kind: attribute, name, args}`, and type and enum
declarations into `{kind: type, ...}` and `{kind: enum, ...}`. A definition may
override any of them. Base also has checks, which run before a definition's
own: names of types, enums, fields and members are unique, type names resolve
and get the right number of arguments, and attributes are known ones.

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
| `{ $concat: [t1, t2] }` | the lists `t1` and `t2` as one list |
| `{ $has: t }` | whether `t` is not `null`, such as whether an optional `"?"` was written |
| `{ $words: t }` | the name `t` as people read it: `dueDate` is `Due date` |
| `{ $duration: t }` | `t` (`30s`, or in words, such as `500 milliseconds`, `0.5 seconds`, `30 seconds`, `1 minute`, `2 hours`, `7 days`) in whole milliseconds |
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

The same mistake at the same place is reported once, also when two checks find it.

A **path** is `field`, `a.b`, `list[*]` (every item), `list[k=v]` (items
whose `k` is `v`), or `obj.@keys` (an object's keys).

### `unique`: names, and what they declare

```yaml
- unique: name           # the path of the name
  on: [eager, lazy]
  namespace: entries     # checks with the same namespace share names
  within: lazy           # names are unique per enclosing lazy, not per block
  declare: data          # declare a symbol of this kind for `ref`
  export: true           # top-level symbols are visible to other blocks (default), see below
```

A name is a string or a number, such as a status that may be declared once.
`unique: [part, thing]` takes several paths that are a name together, joined by a
space: the same `part` of another `thing` is not a duplicate. It is reported at the
first path, and a node that lacks one of them has no name.

Default code `duplicate`. The later one in the source is reported. A top-level
symbol `n` of block `b` with keyword `k` is visible elsewhere as `k.b.n`
(`k.n` for a block without a name). With `export: shared`, every block of the
same module that a file reaches also sees it as `n`, and `n` is declared once
among them. A program can then be split over files without naming the blocks.
With `export: false` no other block sees it.

When the block's whole AST is a node with a `kind`, names `within` that kind are
top-level ones.

### `ref`: names that must resolve

```yaml
- ref: name                # path of the name; a list path checks each item
  on: named
  to: [type, typeParam]    # kinds of symbol it may resolve to
  builtins: { String: 0, Map: 2 }   # names that always resolve, with their argument count
  arguments: { ref: "args[*]", decl: "params[*]", compare: count }   # see below
  scope: { of: view, name: about, to: thing }   # see below
  after: { branches: [optionalPart] }   # see below
  target:                  # extra diagnostics depending on what it resolved to
    - when: { field: kind, equals: eager }
      severity: warning
      code: needs-eager
      message: "`{value}` is already loaded"
```

A name is a string or a number, as for `unique`; other values are not checked.

An undotted name resolves through the scopes of enclosing nodes (from
`unique ... within`), then the block; a declaration of an expected kind wins
over one of another kind. Names that other blocks share (`export: shared`) come
last. A dotted name that this block does not declare as it is resolves against the exports of
every block of the file and of the files it imports, directly or through another.
When a declared name is nearly the same, the message ends with `did you mean ...?`.
Codes: `unresolved`, `wrong-kind`, `arguments`.

`scope` looks an undotted name up inside another declaration instead. `of` is one
kind or a list; the nearest such node counts, the one with the name included. Here a
name inside a `view` node is one declared `within` the `thing` that the view's
`about` names, in this block or shared by another:

```yaml
- { unique: name, on: thing, declare: thing, export: shared }
- { unique: name, on: field, within: thing, declare: field }
- { ref: about, on: view, to: thing }
- { ref: name, on: fieldRef, to: field, scope: { of: view, name: about, to: thing } }
```

When the `thing` itself does not resolve, only that is reported.

`after` is for languages whose lines happen in order. In one block, the
declaration must come before the name that refers to it (code `early`). When it is
inside a node of one of the `branches` kinds, the name must be inside that node
too, in any block, because the branch may not be taken (code `skipped`). `early`
and `skipped` give their messages. Without `branches`, only the order counts. The
order of two blocks is not known, so it is not checked. A declaration that refers to
itself is not early; a [`cycle`](#cycle-things-that-need-each-other-in-a-circle) check reports that.

```yaml
- ref: fact
  on: use
  to: fact
  after:
    branches: [onlyIf]
    early: "`{value}` is not known yet"
    skipped: "`{value}` is known only when a condition holds"
```

`arguments` compares what the reference gives with what it resolved to:

| Key | Meaning |
|---|---|
| `ref` | the path of the arguments given, on the reference |
| `decl` | the path of those that must be given, on the declaration |
| `compare` | `names` (default): the names must match; `count`: their number |
| `optional` | the path of those that may be given but need not be |
| `fields` | fields of the declaration that are arguments themselves when set, such as `body`; one whose type is nullable may be left out |
| `partial` | a boolean field of the reference that, when true, lets it leave arguments out |

```yaml
arguments:
  ref: args.@keys
  decl: "params[optional=false].name"
  optional: "params[optional=true].name"
  fields: [body]
```

`compare` compares values: one where the reference stands with one of what it
resolved to. Here a page may not promise to be faster than what it uses, and only uses
what lists it:

```yaml
- ref: name
  on: use
  to: source
  compare:
    - { of: page, ref: withinMs, is: at least, decl: withinMs, code: too-fast }
    - { of: page, ref: name, is: one of, decl: "for[*].name", code: not-for }
```

| Key | Meaning |
|---|---|
| `ref` | a path where the reference stands: on its node, or on the nearest node of the kinds in `of` around it |
| `is` | `at least` or `at most`, for numbers, or `one of` |
| `decl` | a path on the declaration |
| `when`, `unless` | conditions on the reference's node |
| `severity`, `code`, `message` | as for every check; `{here}` and `{there}` are the two values |

Nothing is compared when either side has no value. Default code `compare`.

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
- assert: { field: default, missing: false }
  on: state
  unless: { field: type.kind, equals: nullable }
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

`by` is required. Default code `unused`. Runs after every block of every file is linked, so
verify a folder and not one file: what is used only from files that are not there counts as
unused.

### `cycle`: things that need each other in a circle

```yaml
- cycle: name              # the path of the name, for the message
  on: service
  by: { on: need }         # the references to follow; `within` as in `unused`
```

One node leads to another when a reference in it resolves to the other. Each circle
is reported once, at the reference that closes it, also when it goes through several
files. A node that refers to itself is a circle. Default code `cycle`. A message may
use `{circle}`, such as `Orders -> Seats -> Orders`, and `{value}`, its first name.

### Conditions

| Condition | Holds when |
|---|---|
| `{ field: p, exists: true }` | `p` has a value that is not `null` or `[]` (`false`: it has none) |
| `{ field: p, missing: true }` | `p` is absent or `null`; unlike with `exists`, `[]` is a value (`false`: it has one) |
| `{ field: p, equals: v }` | `p` has values and each equals `v` |
| `{ field: p, in: [...] }` | ... each is one of these |
| `{ field: p, matches: "re" }` | ... each matches this regular expression |
| `{ field: p, min: a, max: b }` | ... each is a number in range |
| `{ field: p, rule: r }` | ... each was produced by grammar rule `r` |
| `{ all: [...] }`, `{ any: [...] }`, `{ not: c }` | combinations |

Without `field`, a condition tests the node itself.

## Colours

`highlight` says which colour each name gets, and is required:
[highlighting.md](highlighting.md).

`format` gives the DSL's own symbols their spaces when files are laid out:
[formatting.md](formatting.md).

## Errors in a definition

`delight verify <folder>` reports what is wrong with a definition, most of it with the line. That
includes a mapping or a check that cannot fit the rest:

- a mapped rule or case that the grammar lacks, a child that the rule does not have, or a
  template that does not exist
- a check on a kind that no mapping makes, or on a field that kind does not have
- a `{path}` in a message that is not there

It reports only what is certain, with one exception: a kind that only a program writes, in an object
of its own such as `{ kind: "lamp" }`, is reported as unknown. So some mistakes are left for you to find:

- **Kinds**, when a mapping takes one from the source (`kind: $0`): any kind may then exist.
- **Later steps of a path.** For `type.name`, `name` only has to be a field of something. When a
  program can write objects of its own (`Value`, or a mapping with `$object`), later steps are not
  checked at all.
- **The `to` of a `ref`, fields of what it resolves to, and the kinds in `by`**, since they may be
  another module's.
- **The wrong child.** With `equals: $4` for `$3`, a keyword is where the value should be.

So look at the output of `delight generate`, and verify a program with a mistake for every check.

In a file that uses the definition, all of this is reported at the `use` line as `unknown-module`.
What is wrong only for some programs is reported at the block as `definition`.
