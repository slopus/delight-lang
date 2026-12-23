# Happy, described in Delight

Two specs at full size, and a program that runs on one of them, written from Happy's code in December 2026:

| | What | Entry |
|---|---|---|
| [api/](api) | Every HTTP API Happy serves, in 66 [`delight/api`](../dsl/api/README.md) blocks: 836 endpoints, 179 realtime events and the types they carry. | [api.delight](api.delight) |
| [desktop/](desktop) | The state of the desktop app, in 30 [`delight/store`](../dsl/store/README.md) blocks that import the API: what is loaded on start, what a screen loads, which events keep it current, and every action and mutation. | [desktop.delight](desktop.delight) |
| [sync/](sync/README.md) | How the desktop stays the same as the server: a reducer declared in 160 lines of Delight, on a library that does the low-level work, tested on a bad network. | [sync/sync.delight](sync/sync.delight) |

```sh
delight verify happy
delight generate -o api.json happy/api.delight
delight generate -o desktop.yaml happy/desktop.delight   # the API it uses, too
```

The two specs only describe Happy; `sync/` runs. Nothing in Happy uses any of them yet.

## The API

A block is one part of the API, named as clients think of it: `api.tasks`,
`api.messaging`, `api.vaults`. `api.common` has the errors, identifiers and
times all share, and `api.events` the one journal of changes, with every
event's payload.

`serves` says who answers a block, or one endpoint that differs from it:

| `serves` | Who |
|---|---|
| `cloud` | Happy Cloud, the cluster |
| `local` | the agent daemon on a person's own computer |
| `account` | the accounts service: sign-in, a person's servers, invitations |
| `plugins` | the host outside services call: webhooks and OAuth callbacks |
| `internal` | listeners only the cluster's own processes reach |

Where the cloud and the daemon differ, the desktop's client types and the
server's code decided over prose. Fields that are free JSON in the code are
`Json` here.

Left out on purpose: routes that only answer that they are gone (task pins, the
old surface routes, changing `/v0/runners`), and catch-all proxies, whose real
endpoints are in `api.appApi`.

Two parts are ahead of or outside the cluster's code this was read from. The
desktop calls them, but no route for them was found there: `api.pipelines`, and
starting and renewing a viewer in `api.previews`. Their shapes are the
desktop's.

## The desktop's state

One store per area, such as `store.tasks`, `store.conversation` or
`store.settings`. Each one's comment names the desktop stores it replicates;
several small ones became one block.

- `scope` is what a copy of the store belongs to: the whole `app`, this
  `device`, or one `server` the app is connected to.
- `idempotencyKey: mutationId`: every mutation sends one mutation ID, the same
  for all its retries.
- An `optimistic` entry shows the change at once and takes it back when the
  server refuses. The refusal stays in a `failure` state until dismissed.
- `live` events carry what changed; on `refetch` events, and when a version
  does not follow the one held, the entry is read again.
- `refresh: 4s` on a lazy entry is a page that polls while it is on screen,
  where no event says that something changed.
- `sync: manual` entries are read by the app's own logic, such as before
  resuming an upload.

What it does not say, because a spec is shallow: how a derived entry is
computed, how pages and events are merged, and what the windows do with frames,
media and measurements. Avatars and other pictures that views load straight
from their URL are not entries either.

## Keeping it true

`npm test` compiles both and fails on any diagnostic: a store that calls an
endpoint that is gone, leaves out an argument it needs or follows an unknown
event is an error. Nothing compares them with Happy's code; when that changes,
change these files too.
