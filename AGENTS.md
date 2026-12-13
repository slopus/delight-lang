# Project Instructions

Every project requirement must be documented in `INPUTS.md`.

- Add each new requirement before implementing it.
- Keep requirements concise, numbered, and in the order received.
- Update an existing requirement only when the user clarifies or replaces it.
- Treat `INPUTS.md` as the source of truth for the project's intended behavior.

## Rules

- No `unsafe` in the compiler, the runtime or generated code: each is `#![forbid(unsafe_code)]`. The only exception is `ffi/`, the C boundary for native hosts, where each `unsafe` block says why it is sound.
- The checker catches every error a user can make. Generated Rust that fails to compile is a compiler bug; add a test for it in `compiler/tests/`.
- A language change updates the README's language section, `examples/`, and the tests in the same commit.
- Run `cargo fmt --all`, `cargo clippy --workspace --all-targets` and `cargo test --workspace` before pushing.
- Rust work runs on the Linux computers. Only iOS and Android builds run on the Mac minis.
