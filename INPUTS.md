# Inputs

Requirements in the order they were given. This file is the source of truth for
what Delight is meant to be.

## Goal

1. Delight is a language for building delightful UI apps that run anywhere and are always nice and performant.
2. Compilable like [Blood](https://blood-lang.org/): ahead-of-time native code (and later wasm), no garbage collector, and no `unsafe` in app code. Safety comes from what the compiler checks.
3. Simple like [Loom](https://github.com/TelegramMessenger/Loom): small screens are small programs, state drives the view, and only what changed is updated.

## Rendering

4. iOS and Android render like [UltraView](https://github.com/slopus/ultraview): layout, text and drawing happen off the main thread, and the main thread only applies finished results. On iOS, Delight renders through UltraView itself.
5. On mobile and native we may reimplement physics (scrolling, springs, gestures). On the web we don't: the web renders to the DOM and keeps the browser's own scrolling and physics.

## Syntax

6. Not Kotlin-like (you can't tell declarations from imperative code), not Loom-like (too Swift), not JSX (XML in code). Instead:
   - A view is a tree of declarations only. Each line is an element with `key: value` properties, and indented lines are its children. There are no method chains and no closing tags.
   - Imperative code only ever follows `->`: a one-line handler on an element, or a `fn`. The compiler rejects statements in a view and elements in a `fn`.
   - One small expression language everywhere, with `{expr}` interpolation in strings.
   - Blocks are indented, as in Python.
7. There is no separate `action` keyword. Everything is `fn`, and the compiler infers what a function does: pure, changes state, or main-thread-only.

## Concurrency

8. An actor-like system that doesn't look like one. Code reads as single-threaded, and the compiler places each piece from what it touches:
   - main lane: state marked `on main` and per-frame work such as dragging and scrolling, with no thread hop;
   - app lane (the default): all other state, changed one step at a time;
   - work: pure functions (no state) run on a pool automatically, such as resizing an image.

   A result from pure work is assigned later as its own step, and the latest request wins (a stale result is dropped). Tests run on one deterministic scheduler, so concurrency is easy to test and reason about.

## First renderer

9. The first renderer is iOS: a bootstrap iOS app generated with XcodeGen and buildable with [xtool](https://xtool.sh/documentation/xtool/), built on a Mac mini other than Kirills-Mini.
