# `delight/store`

The data an app keeps in memory, and when each piece is loaded and synced with
the server. The spec says *what* is kept and *when* it is fresh; how it is
stored, fetched, cached or rendered is up to whoever implements it from the
AST.

Definition: [dsl.yaml](dsl.yaml), grammar: [store.ohm](store.ohm).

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
| `state name: Type = literal` | Local UI state, never synced. Starts at the literal; it may be left out only for an optional type, which then starts at `null`. |
| `eager name: Type from <call>` | Loaded when the app starts. |
| `lazy name(params): Type from <call>` | Loaded on demand: with `sync: open` (the default) when a screen that needs or prefetches it opens, with `sync: manual` only when the app asks. Parameters make it a family of entries, one per set of arguments, such as one `todo` per `id`. |
| `mutation name(params) via <call>` | A change sent to the server, and the entries it changes optimistically or invalidates. |
| `screen Name(params)` | A screen and the entries it loads when it opens. |

`state`, `eager`, `lazy` and `mutation` share one namespace; screens have their
own.

A `<call>` names an endpoint of an API block with named arguments:
`api.todos.get(id: id)`. An argument that is just a name may drop its label:
`get(id)` means `get(id: id)`. An argument is a parameter, a state, eager or
lazy entry, a literal, or a `[list]` or `{ object }` of those.

`Type` is what the app keeps, usually API types such as `[api.todos.Todo]`.
Whether it matches what the endpoint returns, and whether arguments match the
endpoint's parameters, is left to implementors.

## Options

Options follow a declaration in braces as `key: value`, separated by
newlines, spaces or commas. An option a declaration does not have, or a
value of the wrong form, is a syntax error.

| Option | On | Value | Default | Meaning |
|---|---|---|---|---|
| `persist` | state, eager, lazy | `true` / `false` | `false` | Kept across launches; on start the app shows the saved value until it syncs. |
| `blocking` | eager | `true` / `false` | `true` | Whether the first screen waits for it. |
| `refresh` | eager | `foreground`, a duration, or a list of both | none | Synced again when the app returns to the foreground, and/or this often. |
| `sync` | lazy | `open` / `manual` | `open` | Synced when a screen that needs it opens, or only when the app asks. |
| `stale` | lazy | duration | none | When a screen opens and the entry is older than this, it is synced again. Without it, an entry loaded once is not refetched while it is in memory. |
| `evict` | lazy | duration | none | Dropped from memory this long after the last screen using it closes. |
| `key` | lazy | a field name | none | The field that identifies an item of a list, so changes merge into the list. |
| `page` | lazy | `cursor` / `offset` | none | The list is loaded page by page. |
| `optimistic` | mutation | entries | `[]` | Changed locally before the server answers; rolled back if it fails. |
| `invalidates` | mutation | entries | `[]` | Synced again after the server answers. |
| `needs` | screen | entries | `[]` | Synced when the screen opens; the screen waits for them. |
| `prefetch` | screen | entries | `[]` | Synced when the screen opens, without waiting. |

*Entries* are one eager or lazy entry or a list of them: `todos`,
`[todos, todo(id)]`. A parameterized entry gets exactly its parameters as
arguments. Durations are `250ms`, `30s`, `5m`, `1h` or `7d`.

## AST

Every key is always present; durations are milliseconds.

```ts
type Store = {
  state: State[]; eager: Eager[]; lazy: Lazy[]; mutations: Mutation[]; screens: Screen[];
}

type State = {
  kind: "state"; name: string; doc: string | null; type: Type;
  default: string | number | boolean | null; persist: boolean;
}

type Eager = {
  kind: "eager"; name: string; doc: string | null; type: Type; source: Call;
  blocking: boolean; persist: boolean;
  refresh: { everyMs: number | null; onForeground: boolean };
}

type Lazy = {
  kind: "lazy"; name: string; doc: string | null; params: Param[]; type: Type; source: Call;
  sync: "open" | "manual"; staleMs: number | null; evictMs: number | null;
  key: string | null; page: "cursor" | "offset" | null; persist: boolean;
}

type Mutation = {
  kind: "mutation"; name: string; doc: string | null; params: Param[]; target: Call;
  optimistic: Entry[]; invalidates: Entry[];
}

type Screen = {
  kind: "screen"; name: string; doc: string | null; params: Param[];
  needs: Entry[]; prefetch: Entry[];
}

type Param = { kind: "param"; name: string; type: Type }
type Call = { kind: "call"; endpoint: string; args: Record<string, Expr> }   // "api.todos.get"
type Entry = { kind: "entry"; name: string; args: Record<string, Expr> }

type Expr =
  | string | number | boolean | null
  | { kind: "ref"; name: string; args: Record<string, Expr> }   // a parameter or an entry
  | { kind: "list"; items: Expr[] }
  | { kind: "object"; entries: Record<string, Expr> }

type Type =
  | { kind: "named"; name: string; args: Type[] }   // "String", "api.todos.Todo"
  | { kind: "list"; of: Type }
  | { kind: "optional"; of: Type }
```

Exports: state entries as `state`, eager and lazy entries as `data`,
mutations as `mutation`, screens as `screen`.

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The body does not match the grammar, including unknown options and values of the wrong form. |
| `duplicate` | error | A name or a parameter is declared twice. |
| `duplicate-key` | error | An option or argument is given twice. |
| `state-default` | error | A state of a non-optional type has no default. |
| `unresolved` | error | A type, endpoint, entry or name in an argument is not declared. |
| `wrong-kind` | error | A name resolves to the wrong kind of thing, such as a type after `from`. |
| `arguments` | error | An entry is given other arguments than its parameters, or a type the wrong number of type arguments. |
| `needs-eager` | warning | A screen needs an eager entry, which is already loaded. |
| `needs-manual` | warning | A screen needs a `sync: manual` entry, which opening it will not load. |
| `never-synced` | warning | A `sync: open` lazy entry is in no screen's `needs` or `prefetch`. |
