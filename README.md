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

A file has one `app` line, its `state`, one `view`, any number of `fn`s and
`test`s. Blocks are indented with spaces.

**State.** `state name = value`, or `state name: Type = value`. Types are `Int`
(64-bit, trapping on overflow and division by zero), `Float`, `Bool` and
`String`. A state starts from a constant.

**The view is declarations only.** Each line is an element, then its content,
then `key: value` properties, then an optional `-> handler`. Indented lines below
it are its children.

| Element | Content | Notes |
|---|---|---|
| `column`, `row` | none | flexbox containers: children go below |
| `text` | any value | |
| `button` | a `String` | needs `-> handler` |
| `spacer` | none | takes the free space in its stack |
| `if cond` / `else` | | children appear while `cond` holds |

| Property | Value | On |
|---|---|---|
| `gap`, `padding`, `radius`, `flex` | `Int` points | `gap` on containers |
| `align` | `start`, `center`, `end`, `stretch` | containers |
| `justify` | `start`, `center`, `end`, `between` | containers |
| `font` | `title`, `headline`, `body`, `caption` | `text`, `button` |
| `color` | `primary`, `secondary`, `accent`, `blue`, `red`, `green`, `yellow`, `purple`, `teal`, `surface` | `text`, `button` |
| `background` | a colour | all |
| `id` | a name | all; tests tap by id |

**Imperative code only follows `->`.** A handler is statements on one line,
separated by `;`, or the name of a `fn`. A `fn` is `fn name -> statements`, or
`fn name ->` with an indented block. Statements are `x = e`, `x += e`, `-=`,
`*=`, `/=`, and calls of other `fn`s. The compiler rejects statements in a view
and elements in a `fn`.

**Expressions** are literals, state names, design tokens, `+ - * / %`,
comparisons, `&& || !`, `cond ? a : b`, and strings with `{expr}` inside.

**Tests** use `tap "id or label"`, `expect cond`, `expect_text "text"`, plus
statements and `fn` calls to set things up. `delight test` runs them as Rust
tests.

## How it works

```
.dl → lexer → parser → checker → Rust → cargo → binary, or a static library for a native host
```

- **The checker catches every mistake.** Names, types, which tokens a property
  takes, unique ids, and that every `tap` in a test names a real button. Errors
  point at `file:line:col`, and the generated Rust always compiles.
- **Dependencies are found at compile time.** Each dynamic property becomes a
  plain function of the state, tagged with a bit mask of the state it reads.
  After an action, the runtime compares old and new state into a changed-mask,
  skips subtrees that read none of it, re-evaluates only matching properties,
  and drops values equal to the old ones. There is no runtime dependency
  tracking and no virtual DOM diff.
- **Native hosts apply ops.** The runtime never draws on a device. It emits
  batches of ops (`create`, `set`, `children`, `remove`; see
  [runtime/src/ops.rs](runtime/src/ops.rs)), and a host applies each batch in
  one transaction, and sends back events (taps, text edits, submits, moves).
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

Android and the web on the DOM; scrolling and other physics on iOS; lists
with `for`, components and records; `fn` parameters and pure functions on a
worker pool; `state … on main`; animation.
