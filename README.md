# Delight

A language for delightful UI apps that run anywhere and are always nice and
performant. It compiles ahead of time to native code through Rust, with no
garbage collector and no `unsafe` in app code. Requirements are in
[INPUTS.md](INPUTS.md).

```
app Counter

state count = 0
state step = 1
state name = "Delight"

view
  column gap: 12, padding: 24
    text "Hello, {name}!", font: title
    text "Count: {count}", color: count < 0 ? red : primary, id: count

    row gap: 12, align: center
      button "-" -> count -= step
      button "+" -> count += step
      spacer
      button "step {step}", id: step -> toggleStep

    if count >= 10
      text "That's a lot of counting.", font: caption, color: secondary

fn toggleStep -> step = step == 1 ? 10 : 1

test "taps change the count"
  tap "+"
  tap "+"
  tap "-"
  expect_text "Count: 1"
```

## Try it

```sh
cargo run -- check examples/counter.dl     # names, types, tokens and ids
cargo run -- test  examples/counter.dl     # the file's `test` blocks
cargo run -- run   examples/counter.dl     # an interactive terminal window
cargo run -- run   examples/counter.dl -- --tap + --snapshot   # or --html, --ops, --stats
cargo run -- run   examples/feed.dl --release -- --timing --tap top --tap like --window feed 500 530   # time and op bytes per step
cargo run -- emit  examples/counter.dl     # the generated Rust
cargo run -- staticlib examples/*.dl --target aarch64-apple-ios-sim -o libdelight_app.a   # every app in one library
```

On a Mac, the counter as an iOS app (see [iOS](#ios)):

```sh
ios/scripts/build-rust.sh          # the app's Rust half, as ios/build/DelightCore.xcframework
cd ios && xcodegen                 # writes Delight.xcodeproj (not committed)
xcodebuild test -project Delight.xcodeproj -scheme Delight \
    -destination 'platform=iOS Simulator,name=iPhone 17 Pro'
```

## The language

A file has one `app` line, its `type`s and `state`, one `view`, any number of
`fn`s and `test`s. Blocks are indented with spaces. [examples/todo.dl](examples/todo.dl)
and [examples/feed.dl](examples/feed.dl) use everything below.

**Types.** `Int` (64-bit, trapping on overflow and division by zero), `Float`,
`Bool`, `String`, records and lists. A record is a `type` with one field per
line; a field may have a default:

```
type Item
  id: Int
  title: String
  done: Bool = false
```

`Item(id: 1, title: "Milk")` makes one (fields by name, defaults filled in) and
`item.title` reads a field. `[Item]` is a list of them: `[a, b]`, `[]` where the
type is known, `[post(i) for i in range(0, 100)]`, `items[i]` (trapping when out
of range) and `items.count`. Values never change in place: a list operation
returns a new list, and lists share their items, so copying one is O(1).

| List operation | Result |
|---|---|
| `add(x)`, `insert(i, x)`, `removeAt(i)` | the list with `x` added at the end or at `i`, or without item `i` |
| `move(from, to)` | the item at `from` moved so it ends up at `to` |
| `sortBy(field)`, `sortByDesc(field)` | sorted by a field, stably |
| `shuffle(seed)` | shuffled, the same way for the same seed |
| `indexOf(field: value)` | the first index whose field equals the value, or -1 |
| `count`, `count(field: value)` | how many items, or how many match |

**State.** `state name = value`, or `state name: Type = value`. A state starts
from a constant, which may call pure `fn`s.

**The view is declarations only.** Each line is an element, then its content,
then `key: value` properties, then an optional `-> handler`. Indented lines below
it are its children.

| Element | Content | Notes |
|---|---|---|
| `column`, `row` | none | flexbox stacks: children go below |
| `stack` | none | children layered on top of each other, first at the back |
| `list` | none | a virtualized vertical list whose children are its rows |
| `text` | any `Int`, `Float`, `Bool` or `String` | |
| `button` | a `String` | needs `-> handler` |
| `image` | a `String`: the asset's name | |
| `field` | a place to edit: a `String` state or `item.title` | editable single-line text; `->` runs on return |
| `spacer` | none | takes the free space in its stack |
| `if cond` / `else` | | children appear while `cond` holds |
| `for item in list, key: item.id` | | children once per item; `for item, i in list` names the index too |

Any element but `spacer` can take a `-> handler`, which runs when it is tapped:
`text item.title -> editing = item.id`. A `field` writes each edit to its place
and runs its handler on return. A `list` with `reorderable: true` names a
`fn reorder(from: Int, to: Int)` after `->`, and holds one `for` with one element
per item.

| Property | Value | On |
|---|---|---|
| `gap`, `padding`, `radius`, `flex` | `Int` points | `gap` on `column`, `row`, `list` |
| `align` | `start`, `center`, `end`, `stretch` | `column`, `row` |
| `justify` | `start`, `center`, `end`, `between` | `column`, `row` |
| `font` | `title`, `headline`, `body`, `caption` | `text`, `button`, `field` |
| `color` | `primary`, `secondary`, `accent`, `blue`, `red`, `green`, `yellow`, `purple`, `teal`, `surface` | `text`, `button`, `field` |
| `background` | a colour | all |
| `fit` | `fill`, `fit` | `image` |
| `placeholder` | `String` | `field` |
| `editing` | `Bool`: focused, keyboard up | `field` |
| `reorderable` | `Bool` | `list` |
| `animate` | `none`, `spring`, `quick`, `gentle` | all; rows of a `for` default to `spring` |
| `opacity`, `scale`, `offset_x`, `offset_y` | `Float` | all |
| `id` | a name | all; tests find elements by id |

**Rows are keyed.** A `for` row keeps its nodes for as long as its item exists,
found by the item's identity and else by its `key`. A change to one item
re-evaluates that row alone; a reorder evaluates nothing in any row and sends
the list's new order as one `children` op, which hosts animate. Each depth of
nested `for`s has its own item and index, so a change to an inner item
re-evaluates that inner row and not its siblings; `for`s nest at most 4 deep,
and an app holds at most 56 states.

**Lists are windowed.** A `list` whose rows come from one `for` with one
element per item sends every row's id, but makes the content of only the rows
in its window: the first 30, until the host asks for others. A change to an
item outside the window costs nothing until the row comes into view. Opening
the 10,000-post feed is 653 ops (86 KB) instead of 210,023 (12.6 MB), and a
like is 0.07 ms of core time. See [docs/protocol.md](docs/protocol.md#windowed-lists).

**Imperative code only follows `->`.** A handler is statements on one line,
separated by `;`, or a call of a `fn`. Statements are `place = e`, `+=`, `-=`,
`*=`, `/=`, calls `name(args)`, and `if`/`else` blocks in a `fn`. A place is a
state, the item of a `for` (in its rows' handlers), or a field or index of one:
`item.done = !item.done`, `items[i].title = "x"`. The compiler rejects
statements in a view and elements in a `fn`.

**Everything is `fn`.** `fn name(a: Int, b: String) -> statements` (or `->`
and an indented block) changes state. `fn name(a: Int): Type = expr` is pure: it
returns a value and can't read state, so it can run anywhere, also in a
state's start value. The compiler records which `fn`s change state.

**Expressions** are literals, names, design tokens, `+ - * / %`, comparisons,
`&& || !`, `cond ? a : b`, strings with `{expr}` inside, fields, indexes, calls
of pure `fn`s, records, lists and list operations.

**Tests** use `tap "id or text"`, `enter "field id or placeholder", "text"`,
`submit "field"`, `move "list id", from, to`, `expect cond`,
`expect_text "text"`, plus statements and `fn` calls to set things up.
`delight test` runs them as Rust tests.

## How it works

```
.dl → lexer → parser → checker → Rust → cargo → binary, or a static library for a native host
```

- **The checker catches every mistake.** Names, types, which tokens a property
  takes, unique ids, and that every `tap` in a test names a real button. Errors
  point at `file:line:col`, and the generated Rust always compiles.
- **Dependencies are found at compile time.** Each dynamic property becomes a
  plain function of the state, tagged with a bit mask of the state it reads
  (and, in a `for`, whether it reads the row's item or index).
  After an action, the runtime compares old and new state into a changed-mask,
  skips subtrees that read none of it, re-evaluates only matching properties,
  and drops values equal to the old ones. There is no runtime dependency
  tracking and no virtual DOM diff.
- **Native hosts apply ops.** The runtime never draws on a device. It emits
  batches of ops (`create`, `set`, `children`, `remove`; see
  [runtime/src/ops.rs](runtime/src/ops.rs)), and a host applies each batch in
  one transaction, and sends back events (taps, text edits, submits, moves,
  and the window of rows a list should fill).
  [docs/protocol.md](docs/protocol.md) is the reference a host follows. On iOS the host maps them onto UltraView nodes, which lay
  out, measure text and draw off the main thread. `delight staticlib` builds
  one or more apps as one C library with the interface in
  [ffi/include/delight.h](ffi/include/delight.h); `delight_open_app` picks
  an app by name.
- **Terminal and HTML** renderers are built in, for tests, snapshots and quick
  previews.

## iOS

`ios/` is the iOS host: a small Swift package that renders a Delight app
through [UltraView](https://github.com/slopus/ultraview), pinned by revision in
`ios/Package.swift`.

- **The main thread only applies.** The app runs on one serial queue: opening
  it, taps, reading ops and changing nodes. Each batch of ops becomes one set
  of UltraView node changes there; UltraView lays out (Yoga), measures text and
  draws off the main thread, and the main thread applies its commits. A press
  arrives as UltraView's `onPress` and goes straight back to the queue.
- **Mapping.** `column` and `row` are flexbox `UltraNode`s (a column aligns its
  children at the start, a row centres them, as the HTML renderer does);
  `text` is an `UltraTextNode`; `button` is a tappable text node with a tinted
  fill; `spacer` is a node with `flex: 1`. Colour tokens have light and dark
  variants, fonts follow Dynamic Type, and each text carries its content as its
  accessibility label, so VoiceOver and UI tests read it.
- **Modules.** `DelightHost` (ops decoding, the node tree, the session; no
  UIKit, no Rust, so its tests run on Linux too), `DelightCore` (the Rust app,
  module of `ffi/include`), `DelightRuntime` (the session over the C
  interface) and `DelightApp` (the app).
- **Building.** `ios/scripts/build-rust.sh [app.dl]` builds the app with
  `delight staticlib` for the device, the simulator and macOS into
  `ios/build/DelightCore.xcframework` (default `examples/counter.dl`). Then
  `xcodegen` and Xcode or `xcodebuild` as above, or `xtool dev build` in
  `ios/` for `xtool/DelightApp.app` (`--triple arm64-apple-ios26.0-simulator`
  for the simulator). `swift test` in `ios/` runs the host's tests, plus the
  real counter's when the xcframework is built.

## Layout

| Path | What |
|---|---|
| `compiler/` | `delight`: lexer, parser, checker, Rust emitter and the CLI |
| `runtime/` | templates, the live tree, ops, and the terminal and HTML renderers |
| `ffi/` | the C interface for native hosts; the only crate with `unsafe` |
| `ios/` | the iOS host on UltraView: Swift package, XcodeGen and xtool specs |
| `examples/` | example apps; `cargo test` runs each one's tests |

## Not built yet

Android and the web on the DOM; scrolling and other physics on iOS; components;
pure functions on a worker pool; `state … on main` and `drag` bindings;
the iOS host sending `window` events as it scrolls.
