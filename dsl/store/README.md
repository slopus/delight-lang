# `delight/store`

The data an app keeps in memory, and when each piece is loaded and synced with
the server. The spec says *what* is kept and *when* it is fresh; how it is
stored, fetched, cached or rendered is up to the implementor.

```delight
use "delight/api"
use "delight/store"

store app {
  /// The signed-in user; the first screen waits for it.
  eager me: api.todos.User from api.todos.me { persist: true, refresh: [foreground, 1h] }

  state filter: String = "all" { persist: true }

  lazy todos: [api.todos.Todo] from api.todos.list { key: id, page: cursor, stale: 30s }
  lazy todo(id: api.todos.TodoId): api.todos.Todo from api.todos.get(id)
  lazy archive: [api.todos.Todo] from api.todos.list(done: true) { sync: manual }

  mutation toggle(id: api.todos.TodoId, done: Bool) via api.todos.update(id, body: { done: done }) {
    optimistic: [todos, todo(id)]
  }

  screen TodoList { needs: todos }
  screen TodoDetail(id: api.todos.TodoId) { needs: todo(id), prefetch: todos }
}
```

## Declarations

| Declaration | Meaning |
|---|---|
| `state name: Type = default` | Local UI state. Never synced. Starts at `default`, which is a literal; it may be left out only for an optional type, which then starts at `null`. |
| `eager name: Type from <endpoint>` | Loaded when the app starts. With `blocking: true` (the default) the first screen waits for it. |
| `lazy name(params): Type from <endpoint>` | Loaded on demand. With `sync: open` (the default) it is synced when a screen that `needs` or `prefetches` it opens; with `sync: manual` only when the app asks for it. Parameters make it a family of entries, one per argument set, such as one `todo` per `id`. |
| `mutation name(params) via <endpoint>` | A change sent to the server, and which entries it updates optimistically or invalidates. |
| `screen Name(params)` | A screen and the entries it loads when it opens. |

`state`, `eager`, `lazy` and `mutation` share one namespace; screens have their
own.

An `<endpoint>` is an endpoint of an API block, called with named arguments:
`api.todos.get(id: id)`. An argument that is a bare name may drop its name:
`get(id)` means `get(id: id)`. Arguments may use the declaration's parameters,
state, eager and lazy entries, and literals, lists and objects of them.

The `Type` of an entry is what the app keeps, written with the shared types of
[docs/toolkit.md](../../docs/toolkit.md); it usually names API types such as
`[api.todos.Todo]`. This module does not check that it matches what the
endpoint returns, nor that arguments match the endpoint's parameters; an
implementor may.

## Options

Options follow a declaration in braces, as `key: value`, separated by
newlines, spaces or commas. Defaults apply when an option is absent.

| Option | On | Value | Default | Meaning |
|---|---|---|---|---|
| `persist` | state, eager, lazy | `true` / `false` | `false` | Kept across launches; on start the app shows the saved value until it syncs. |
| `blocking` | eager | `true` / `false` | `true` | Whether the first screen waits for it. |
| `refresh` | eager | `foreground`, a duration, or a list of both | none | Synced again when the app returns to the foreground and/or on this interval. |
| `sync` | lazy | `open` / `manual` | `open` | Synced when a screen that needs it opens, or only when the app asks. |
| `stale` | lazy | duration | none | When a screen opens and the entry is older than this, it is synced again. Without it, an entry loaded once is not refetched while it is in memory. |
| `evict` | lazy | duration | none | Dropped from memory this long after the last screen using it closes. |
| `key` | lazy | a field name | none | The field that identifies an item of a list, so updates merge into the list instead of replacing it. |
| `page` | lazy | `cursor` / `offset` | none | The list is loaded page by page. |
| `optimistic` | mutation | entries | `[]` | Entries changed locally before the server answers, and rolled back if it fails. |
| `invalidates` | mutation | entries | `[]` | Entries synced again after the server answers. |
| `needs` | screen | entries | `[]` | Entries the screen syncs when it opens and waits for. |
| `prefetch` | screen | entries | `[]` | Entries the screen syncs when it opens without waiting for them. |

*Entries* are one eager or lazy entry, or a list of them: `todos`,
`[todos, todo(id)]`. A parameterized entry gets an argument for every
parameter.

## AST

```ts
type Store = {
  state: State[]; eager: Eager[]; lazy: Lazy[]; mutations: Mutation[]; screens: Screen[];
}

type State = { name: string; doc: string | null; type: Type; default: Json; persist: boolean }

type Eager = {
  name: string; doc: string | null; type: Type; source: Call;
  blocking: boolean; persist: boolean;
  refresh: { everyMs: number | null; onForeground: boolean };
}

type Lazy = {
  name: string; doc: string | null; params: Param[]; type: Type; source: Call;
  sync: "open" | "manual"; staleMs: number | null; evictMs: number | null;
  key: string | null; page: "cursor" | "offset" | null; persist: boolean;
}

type Mutation = {
  name: string; doc: string | null; params: Param[]; target: Call;
  optimistic: EntryRef[]; invalidates: EntryRef[];
}

type Screen = {
  name: string; doc: string | null; params: Param[];
  needs: EntryRef[]; prefetch: EntryRef[];
}

type Param = { name: string; type: Type }
type Call = { endpoint: string; args: Record<string, Expr> }   // endpoint: "api.todos.get"
type EntryRef = { ref: string; args: Record<string, Expr> }

type Expr =
  | { ref: string; args?: Record<string, Expr> }   // a parameter or an entry
  | { value: Json }                                // a literal; durations in ms
  | { list: Expr[] }
  | { object: Record<string, Expr> }
```

`params` is `[]` when a lazy entry, mutation or screen has no parameter
list. `Type` is the shared type shape.

Exports: `state` entries as `state`, eager and lazy entries as `data`,
mutations as `mutation`, screens as `screen`.

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `store.duplicate` | error | A name, parameter or argument is declared twice. |
| `store.state-default` | error | A state of a non-optional type has no default, or its default is not a literal. |
| `store.endpoint` | error | `from` or `via` names something that is not an endpoint of another block. |
| `store.unknown-option` | error | The declaration has no such option. |
| `store.duplicate-option` | error | An option is set twice. |
| `store.option-value` | error | An option's value has the wrong form. |
| `store.data-ref` | error | An entry list names something that is not an eager or lazy entry. |
| `store.arguments` | error | An entry is given other arguments than its parameters. |
| `store.argument-name` | error | An argument that is not a bare name has no name. |
| `store.unknown-name` | error | An expression names something that is not a parameter or an entry. |
| `store.needs-eager` | warning | A screen needs an eager entry, which is already loaded. |
| `store.needs-manual` | warning | A screen needs a `sync: manual` entry, which opening it will not load. |
| `store.never-synced` | warning | A `sync: open` lazy entry is in no screen's `needs` or `prefetch`. |

Plus the shared `type.*` and `link.*` codes for types and endpoints.
