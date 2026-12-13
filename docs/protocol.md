# The host protocol

How a native host (iOS today) runs a Delight app: the C functions it calls, the
ops the core sends, and the events the host sends back. The core never draws;
the host owns its view tree and applies what the core says.

## The C interface

[ffi/include/delight.h](../ffi/include/delight.h). Calls on one handle must not
overlap; a host makes them from one serial queue (the app lane).

```c
uint64_t delight_open(void);                                  // the first linked app
uint64_t delight_open_app(const uint8_t *name, size_t len);   // by its `app` name; 0 if none
void     delight_close(uint64_t handle);
bool     delight_tap(uint64_t handle, uint32_t node);         // same as a "tap" event
bool     delight_event(uint64_t handle, const uint8_t *json, size_t len);
size_t   delight_ops_len(uint64_t handle);
size_t   delight_ops_copy(uint64_t handle, uint8_t *buf, size_t cap);
```

After opening, and after every event, the host calls `delight_ops_len` and
`delight_ops_copy` and applies the batch in one transaction.

### Several apps in one library

Each static library bundles Rust's std and exports the same `delight_*`
symbols, so a host links one library holding all its apps:

```sh
delight staticlib examples/counter.dl examples/todo.dl examples/feed.dl -o libdelight_app.a
```

Each app is its own module in one generated crate. `delight_open()` opens the
first file's app; `delight_open_app("Todo", 4)` opens the app whose `app` line
names it (UTF-8, not NUL-terminated). Two files with the same app name are an
error.

## Ops: core → host

JSON lines, one op per line (see [runtime/src/ops.rs](../runtime/src/ops.rs)).
Node 0 is the root container, which fills the screen; every other node is
created before it is set or placed.

```json
{"op":"create","node":1,"kind":"column","tappable":false}
{"op":"set","node":1,"prop":"gap","value":8}
{"op":"children","node":0,"children":[1]}
{"op":"remove","node":4}
```

- `create`: a new node of a kind. `tappable` says whether a tap on it should
  be sent as a `tap` event.
- `set`: one property's new value (a JSON string, number or bool).
- `children`: the complete, ordered child list of a node. Children are
  nodes created earlier, except the rows of a windowed `list` (below), which
  may be ids that have no node yet; a node is in at most one child list.
- `remove`: the node and everything under it are gone. A removed node no
  longer appears in any later `children`, except a row of a windowed `list`
  that was dropped from its window (below). `remove` is only ever sent for a
  node that was created.

### Kinds

| Kind | What the host shows |
|---|---|
| `column`, `row` | flexbox stacks; a column aligns children at the start, a row centres them |
| `stack` | children layered on top of each other, first at the back; every child fills the stack's frame |
| `text` | text (`content`) |
| `button` | a tappable label (`content`), always `tappable` |
| `spacer` | takes the free space along its stack's axis (`flex: 1`) |
| `image` | a bundled image asset (`source`), scaled per `fit` |
| `field` | an editable single-line text field (`value`, `placeholder`, `editing`) |
| `list` | a virtualized, vertically scrolling list; its children are its rows |

Any element can be `tappable` (a `text` or a `row` with a handler); the host
sends a `tap` for a tap on it or inside it, unless a tappable descendant took
the tap.

### Properties

| Prop | Value | On |
|---|---|---|
| `content` | String | `text`, `button` |
| `gap`, `padding`, `radius`, `flex` | Int points | `gap` on `column`, `row`, `list` |
| `align` | `start`, `center`, `end`, `stretch` | `column`, `row` |
| `justify` | `start`, `center`, `end`, `between` | `column`, `row` |
| `font` | `title`, `headline`, `body`, `caption` | `text`, `button`, `field` |
| `color`, `background` | colour token (`primary`, `secondary`, `accent`, `blue`, `red`, `green`, `yellow`, `purple`, `teal`, `surface`) | `color` on `text`, `button`, `field` |
| `source` | String: image asset name | `image` |
| `fit` | `"fill"` (cover, cropping) or `"fit"` (contain) | `image` |
| `value` | String: the field's text | `field` |
| `placeholder` | String | `field` |
| `editing` | Bool: the field has focus and the keyboard is up | `field` |
| `reorderable` | Bool: rows can be dragged to new places | `list` |
| `animate` | `"none"`, `"spring"`, `"quick"`, `"gentle"` | all |
| `opacity`, `scale` | Float (1.0 when unset) | all |
| `offset_x`, `offset_y` | Float points (0.0 when unset), a translation after layout | all |

A property that was never set has the host's default. Floats always carry a
decimal point (`1.0`).

### Lists and rows

A `list`'s children are its rows, one node per row, in order. Row nodes keep
their ids for as long as the item they show exists, so the host diffs
successive `children` of a list **by node id**:

- an id that is new is an insert;
- an id that is gone (it also gets a `remove` if it was filled) is a removal;
- an id at a new index is a move.

A reorder in the app (sorting, moving an item) sends exactly one `children` op
for the list: no row is re-created and no row property is sent, apart from
filling the rows a windowed list now has in its window (below). Rows whose
content changed get `set` ops for those properties only.

### Windowed lists

A `list` whose rows come from one `for` with one element per item (every
reorderable list, and the feed's) is **windowed**: its `children` always hold
every row's id, in order, so the host knows the count, each row's identity and
every move, but the core makes the content of a row (its `create`, its `set`s
and everything under it) only while the row is in the list's **window**.

- The window is a range of row indices, `from` up to but not including `to`.
  It starts as the first 30 rows; the host moves it with a `window` event
  (below), usually to the rows on screen plus about a screen either side.
- **Filled and unfilled rows.** After applying a batch, a host looks at each id
  in a windowed list's `children`: if it has a node for that id, the row is
  filled; if it has none (never created, or `remove`d while its id stayed in
  the list), the row is **unfilled**, a placeholder of estimated height with
  nothing in it. A host decides this per batch, after all of its ops.
- **Filling.** When a row enters the window the core sends its `create`
  (with the row id already in `children`), its `set`s and its subtree, all
  showing the row's current state. No `children` op for the list comes with
  it unless the order changed too. A row that is filled again after a drop is
  created again with the same row id; the nodes under it get new ids.
- **Dropping.** The core keeps the rows within one window's length either side
  of the window (`from - n` to `to + n`, where `n = to - from`) and drops the
  filled rows beyond that: each gets a `remove`, and its id **stays** in the
  list's `children`. A drop is not a removal: the host shows nothing leaving,
  keeps the row's last measured height as its estimate, and the row becomes
  unfilled.
- **Removal.** A row whose item is gone leaves the list's `children` (the next
  `children` op of the list doesn't have its id). Only that is a removal, which
  the host animates. A filled row also gets a `remove`; an unfilled one gets
  none, since it was never created.
- **Changes.** The window stays at the same indices when the list changes. A
  sort or move is still one `children` op, plus the filling of rows that are
  now in the window and were not before, plus drops of filled rows that moved
  far from it, in the same batch. A change to an unfilled row's item costs
  nothing (no evaluation, no op); when it enters the window it shows the
  change. A change to a filled row sends `set`s for what changed, as before.

Other lists, and rows of a `for` outside a `list`, are always fully sent.

For the 10,000-post feed (examples/feed.dl, release build, core time
including encoding):

| Step | Before windowing | Windowed |
|---|---|---|
| open | 210,023 ops, 12.6 MB, 40 ms | 653 ops, 86 KB, 3.2 ms |
| sort (Top) | 2 ops, 58 KB, 2.7 ms | 662 ops, 88 KB, 2.2 ms |
| Newest / Shuffle | 2 ops, 58 KB, 1.7 / 1.3 ms | 662 ops, 87 KB, 1.7 / 1.3 ms |
| like | 1 op, 60 bytes, 0.47 ms | 1 op, 60 bytes, 0.07 ms |
| window moved 30 rows | | 630 ops, 38 KB, 0.08 ms |

A sort is the list's 58 KB `children` op plus the 30 rows it brings into the
window. Opening is mostly the app building its 10,000 posts.

### Animation

See [animation.md](animation.md). `animate` chooses how a node's frame and its
`opacity`, `scale` and offset changes animate:

| Value | Meaning |
|---|---|
| `none` | jump |
| `spring` | the default spring (critically damped, response 0.35 s) |
| `quick` | a stiffer spring (response 0.2 s) |
| `gentle` | a softer spring with a little bounce (response 0.55 s, damping ratio 0.8) |

Rows of a `list` default to `spring`: inserts, removes and moves of rows
animate unless a row says `animate: "none"`. Every other node defaults to
`none`, and the core sends `animate` only when the app sets it (rows of a
`for` outside a `list` get `animate: "spring"` from the compiler). Every
retarget is additive, so an interrupted animation never jumps.

## Events: host → core

`delight_event(handle, json, len)` takes one JSON object and returns false when
the node is gone, is not of the right kind, or the event is invalid. Unknown
extra keys are ignored.

```json
{"event":"tap","node":7}
{"event":"text","node":9,"value":"Buy oat milk"}
{"event":"submit","node":9}
{"event":"move","node":5,"from":3,"to":0}
{"event":"window","node":5,"from":40,"to":90}
```

- `tap`: the node was tapped. The same as `delight_tap(handle, 7)`.
- `text`: the text of a `field` changed, sent on every edit with its whole text.
  The core writes it where the field's value comes from. It does not echo it
  back: the next batch has no `set value` for that field unless the app
  changed the text into something else, in which case the host shows the
  app's text.
- `submit`: return was pressed in a `field`, or it stopped editing (blur).
  Hosts send it once per editing session end. Apps typically set `editing`
  to false in response.
- `move`: a drag in a `reorderable` list was dropped. `from` and `to` are
  indices in the list's current children: the row at `from` is taken out and
  inserted so that it ends up at index `to`.
- `window`: the rows of a windowed `list` the host wants filled, `from` up to
  but not including `to` (row indices, clamped to the list's length; `from`
  must not be greater than `to`). The core answers with the rows entering the
  window and drops the ones far outside it, as described in
  [Windowed lists](#windowed-lists). A host that never sends one sees the
  first 30 rows filled. It returns false for a node that isn't a windowed
  list, or when `from > to`.

### Dragging

During a drag the host moves the rows itself on the main lane (the dragged row
follows the finger; others make room with springs) and sends nothing. On drop
it sends one `move`. The core always answers a `move` with the list's
`children`, in the order the app now has: usually the order the host already
shows, which is nothing to animate. If the app refused the move, that order
puts the row back, and the host animates it there.

### Field focus

`editing: true` makes the host focus the field and show the keyboard (when the
field is created with it, or when it changes to true); `false` resigns focus.
A field the user taps to focus is editing too, without a `set` from the core;
the host sends `submit` when it loses focus either way.
