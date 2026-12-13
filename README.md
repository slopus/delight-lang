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
cargo run -- staticlib examples/counter.dl --target aarch64-apple-ios-sim -o libdelight_app.a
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
  one transaction. On iOS the host maps them onto UltraView nodes, which lay
  out, measure text and draw off the main thread. `delight staticlib` builds
  an app as a C library with the interface in
  [ffi/include/delight.h](ffi/include/delight.h).
- **Terminal and HTML** renderers are built in, for tests, snapshots and quick
  previews.

## Layout

| Path | What |
|---|---|
| `compiler/` | `delight`: lexer, parser, checker, Rust emitter and the CLI |
| `runtime/` | templates, the live tree, ops, and the terminal and HTML renderers |
| `ffi/` | the C interface for native hosts; the only crate with `unsafe` |
| `examples/` | example apps; `cargo test` runs each one's tests |

## Not built yet

The iOS host on UltraView (next), Android, and the web on the DOM; lists with
`for`, components and records; `fn` parameters and pure functions on a worker
pool; `state … on main`; animation.
