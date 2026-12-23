# `delight/store`

The data an app keeps in memory, when each piece is loaded and synced with the
server, and what changes it. The spec says *what* is kept and *when* it is
fresh; how it is stored, fetched, cached or rendered is up to whoever
implements it from the AST.

Definition: [dsl.yaml](dsl.yaml), grammar: [store.ohm](store.ohm).

```delight
use "delight/store"

import "todos.delight"

store app {
  scope: server

  type Draft { title: String, due?: Date }

  /// The signed-in user; the first screen waits for it.
  eager me: api.todos.User from api.todos.me { persist: true, refresh: [foreground, 1h] }

  state filter: "all" | "open" = "all" { persist: true }
  state draft: Draft?

  lazy todos: [api.todos.Todo] from api.todos.list {
    key: id
    page: cursor
    stale: 30s
    live: api.todos.TodoSaved
  }
  lazy todo(id: api.todos.TodoId): api.todos.Todo from api.todos.get(id)
  lazy archive: [api.todos.Todo] from api.todos.list(done: true) { sync: manual }

  /// What the list shows.
  derived shown: [api.todos.Todo] from [todos, filter]

  action filterUpdate(filter: "all" | "open") changes filter
  action draftUpdate(title: String, due?: Date) changes draft

  mutation toggle(id: api.todos.TodoId, done: Bool) via api.todos.update(id, body: { done: done }) {
    optimistic: [todos, todo(id)]
  }
  mutation add(title: String) via api.todos.create(body: { title: title }) {
    invalidates: todos
    changes: draft
  }

  screen TodoList { needs: shown }
  screen TodoDetail(id: api.todos.TodoId) { needs: todo(id), prefetch: todos }
}
```

## Declarations

| Declaration | Meaning |
|---|---|
| `key: value` | A setting of the whole store. Free-form; conventional keys are `scope`, what one copy of the store belongs to (such as `app`, `device` or `server`), and `idempotencyKey`, the body field that carries one ID for a mutation and all its retries. |
| `type`, `enum` | Types of the store's own, written as in [`delight/api`](../api/README.md). |
| `state name(params): Type = default` | Local state, never synced. Starts at the default, a literal or a list or object of them; it may be left out only for a nullable type (`T?`), which then starts at `null`. |
| `eager name: Type from <call>` | Loaded when the app starts, and kept current. |
| `lazy name(params): Type from <call>` | Loaded on demand: with `sync: open` (the default) when a screen that uses it opens, with `sync: manual` only when the app asks. |
| `derived name(params): Type from <entries>` | Computed from other entries whenever they change; never set. How is left to the implementor, and described in its `///` comment. |
| `action name(params) changes <entries>` | A local change: the entries it changes, without a request. |
| `mutation name(params) via <call>` | A change sent to the server, and the entries it changes. |
| `screen Name(params)` | Something that opens and closes, such as a page or a panel, and the entries it syncs while open. |

Parameters make an entry a family, one per set of arguments, such as one
`todo` per `id`. `name?: Type` is a parameter that may be left out.

Everything but screens and types shares one namespace. Other stores name an
entry as `store.<store>.<entry>`.

A `<call>` names an endpoint of an API block with named arguments:
`api.todos.get(id: id)`. An argument that is just a name may drop its label:
`get(id)` means `get(id: id)`. A name that is not an identifier is quoted:
`"If-Match": version`. An argument is a parameter, a state, eager, lazy or
derived entry, a literal, or a `[list]` or `{ object }` of those. A call gives
every path, query and header parameter the endpoint requires, and `body` when
it has one.

`Type` is what the app keeps, usually API types such as `[api.todos.Todo]`.
How it is taken from the response, such as from the `items` of a page, and
whether an argument's type fits, is left to implementors.

*Entries* are one entry or a list of them: `todos`, `[todos, todo(id)]`. An
entry with parameters gets them as arguments. `..` stands for the ones left
out and means every entry held with those given: `todo(..)` is every todo in
memory, `messages(agentId, ..)` every page of one agent's messages.

*Events* are one realtime event of an API block or a list of them:
`api.todos.TodoSaved`.

## Options

Options follow a declaration in braces as `key: value`, separated by
newlines, spaces or commas. An option a declaration does not have, or a
value of the wrong form, is a syntax error.

| Option | On | Value | Default | Meaning |
|---|---|---|---|---|
| `persist` | state, eager, lazy | `true` / `false` | `false` | Kept across launches; on start the app shows the saved value until it syncs. |
| `blocking` | eager | `true` / `false` | `true` | Whether the first screen waits for it. |
| `sync` | lazy | `open` / `manual` | `open` | Synced when a screen that uses it opens, or only when the app asks. |
| `stale` | lazy | duration | none | When a screen opens and the entry is older than this, it is synced again. Without it, an entry loaded once is not refetched while it is in memory. |
| `evict` | lazy | duration | none | Dropped from memory this long after the last screen using it closes. |
| `refresh` | eager, lazy | `foreground`, a duration, or a list of both | none | Synced again when the app returns to the foreground, and/or this often. A lazy entry only while a screen uses it. |
| `live` | eager, lazy | events | `[]` | Events whose payload is merged into the entry. |
| `refetch` | eager, lazy | events | `[]` | Events that only say it changed: it is synced again. |
| `key` | eager, lazy | a field name | none | The field that identifies an item of a list, so changes merge into the list. |
| `page` | eager, lazy | `cursor` / `offset` | none | The list is loaded page by page. |
| `optimistic` | mutation | entries | `[]` | Changed locally before the server answers; rolled back if it fails. |
| `invalidates` | mutation | eager or lazy entries | `[]` | Synced again after the server answers. |
| `changes` | mutation | entries | `[]` | Changed by its progress, answer or failure. |
| `needs` | screen | entries | `[]` | Synced when the screen opens; the screen waits for them. |
| `prefetch` | screen | entries | `[]` | Synced when the screen opens, without waiting. |

Actions and mutations change state, eager and lazy entries. Screens need
eager, lazy and derived ones; needing a derived entry syncs what it is derived
from. Durations are `250ms`, `30s`, `5m`, `1h` or `7d`.

## AST

Every key is always present; durations are milliseconds.

```ts
type Store = {
  settings: Record<string, Json>;
  types: TypeDecl[]; enums: Enum[];               // as in delight/api
  state: State[]; eager: Eager[]; lazy: Lazy[]; derived: Derived[];
  mutations: Mutation[]; actions: Action[]; screens: Screen[];
}

type State = {
  kind: "state"; name: string; doc: string | null; params: Param[]; type: Type;
  default: Json; persist: boolean;
}

type Synced = {
  refresh: { everyMs: number | null; onForeground: boolean };
  live: EventRef[]; refetch: EventRef[];
  key: string | null; page: "cursor" | "offset" | null; persist: boolean;
}

type Eager = Synced & {
  kind: "eager"; name: string; doc: string | null; type: Type; source: Call;
  blocking: boolean;
}

type Lazy = Synced & {
  kind: "lazy"; name: string; doc: string | null; params: Param[]; type: Type; source: Call;
  sync: "open" | "manual"; staleMs: number | null; evictMs: number | null;
}

type Derived = {
  kind: "derived"; name: string; doc: string | null; params: Param[]; type: Type; from: Entry[];
}

type Mutation = {
  kind: "mutation"; name: string; doc: string | null; params: Param[]; target: Call;
  optimistic: Entry[]; invalidates: Entry[]; changes: Entry[];
}

type Action = {
  kind: "action"; name: string; doc: string | null; params: Param[]; changes: Entry[];
}

type Screen = {
  kind: "screen"; name: string; doc: string | null; params: Param[];
  needs: Entry[]; prefetch: Entry[];
}

type Param = { kind: "param"; name: string; optional: boolean; type: Type }
type Call = { kind: "call"; endpoint: string; args: Record<string, Expr> }   // "api.todos.get"
type EventRef = { kind: "eventRef"; name: string }                          // "api.todos.TodoSaved"
type Entry = {
  kind: "entry"; name: string; args: Record<string, Expr>;
  every: boolean;                                 // `..`: every one held with these arguments
}

type Expr =
  | string | number | boolean | null
  | { kind: "ref"; name: string; args: Record<string, Expr> }   // a parameter or an entry
  | { kind: "list"; items: Expr[] }
  | { kind: "object"; entries: Record<string, Expr> }
```

`Type`, `TypeDecl`, `Enum` and `Json` are those of
[`delight/api`](../api/README.md#ast).

Exports: state entries as `state`, eager and lazy entries as `data`, derived
ones as `derived`, mutations as `mutation`, actions as `action`, types and
enums as `type`, screens as `screen`.

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The body does not match the grammar, including unknown options and values of the wrong form. |
| `duplicate` | error | A name, a field or a parameter is declared twice. |
| `duplicate-key` | error | An option or argument is given twice. |
| `state-default` | error | A state of a type that is not nullable has no default. |
| `unresolved` | error | A type, endpoint, event, entry or name in an argument is not declared. |
| `wrong-kind` | error | A name resolves to the wrong kind of thing, such as a type after `from`, or a derived entry an action changes. |
| `arguments` | error | An entry or endpoint is not given an argument it requires, or is given one it does not take; a screen uses `..`; a type gets the wrong number of type arguments. |
| `needs-eager` | warning | A screen needs an eager entry, which is already loaded. |
| `needs-manual` | warning | A screen needs a `sync: manual` entry, which opening it will not load. |
| `never-synced` | warning | A `sync: open` lazy entry is used by no screen and no derived entry. |
| `unknown-attribute` | warning | An attribute `delight/api` does not list. |
