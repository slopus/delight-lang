# Inputs

Requirements in the order they were given. This file is the source of truth for
what Delight is meant to be.

The repository was reset on 2026-12-23. Requirements of earlier iterations (an
ahead-of-time compiled UI language with its own renderer) no longer apply; they
are in the git history.

## Goal

1. Delight is a series of DSL specifications and a toolkit to build new DSLs. It does not implement the DSLs: each spec is shallow on purpose, and it is up to an implementor to turn definitions into an implementation (generated code, a runtime, a server).
2. A Delight program declares the modules it imports. Each module is a grammar plus a converter from the parse tree to an AST. The converter reports problems (diagnostics) with their place in the source.
3. The output of a program is always JSON or YAML.
4. First and foremost, pick a good and portable grammar definition language or library. Decision: Ohm, see [docs/grammar.md](docs/grammar.md).
5. Delight takes DSL source plus DSL definitions and produces the AST, so other languages never parse a DSL directly. DSL definitions are data loaded at runtime (grammar, AST mapping, checks), not code compiled into the toolkit. See [docs/definitions.md](docs/definitions.md).
6. The toolkit is a TypeScript project.

## First DSLs: UI state management and network sync

7. The store DSL (`delight/store`) defines the app's data store: which data is eager (loaded when the app starts) and which is lazy, synced when a screen opens or not synced automatically. See [dsl/store/README.md](dsl/store/README.md).
8. The API DSL (`delight/api`) defines a typical JSON-based API, with documentation and type definitions. See [dsl/api/README.md](dsl/api/README.md).

## Happy, described in Delight

9. Define every API Happy has with the API DSL. See [happy/README.md](happy/README.md).
10. Separately, replicate the state management of Happy's desktop app with the store DSL, importing that API. This needs a file to import other files, and the DSLs to say what Happy's API and state need: unions, absent versus null, streams and bytes, live updates, local actions and derived data. See [happy/README.md](happy/README.md).

## Code highlighting

11. Generate a tree-sitter grammar, with highlighting, for every DSL. Defining a DSL includes defining its code highlighting: a definition without it does not load. Ohm stays the grammar people write and the one that makes the AST; the tree-sitter grammar is generated from it. See [docs/highlighting.md](docs/highlighting.md).

## One program

12. Delight compiles to a single binary that does everything, with nothing else installed.
13. tree-sitter's generator is bundled and linked into it: it runs in the same process, not as another program.

## Commands

14. The program's commands are named for what one does, not for tree-sitter: `delight format`, `delight generate` and `delight verify`. `format` lays out files of any DSL, `generate` makes the AST of a file and the editor grammars of a DSL, `verify` reports every problem. See [docs/formatting.md](docs/formatting.md) and [docs/output.md](docs/output.md).

## Distribution

15. Delight has a logo and a README that shows what it is at a glance.
16. Delight is downloaded from this repository's GitHub Releases, as one self-contained binary per system. It is not published to npm. A GitHub Actions workflow, started by hand, builds, tries and publishes a release. See [docs/releasing.md](docs/releasing.md).
17. Delight presents itself positively, in a voice people can rally around: it gives every domain a higher-level language of its own, in which anything can be expressed, and shares the meaning with every platform as data. It does not call itself an "anti-language". The README's first sentence says plainly what Delight does; the rest follows from it.

## Best practices, by example

18. Twelve worked examples show best practices for making DSLs, each with its own definition under `examples/`: app UI, state machines, agents (a sophisticated one), a network protocol, actors, a messenger with sophisticated state, a distributed backend whose networking is hidden, a deckbuilder and a tower defense game (an engine's language made for one kind of game), events and reducers, durable workflows, and a multiplayer arena game.
19. Each example explains how much simpler the DSL is than code, by comparing it with the same thing written by hand. The goal is ten times simpler. The numbers are measured and shown as they are, and the text says what an implementor still has to write.
20. A guide draws the best practices together, such as when to use reducers and when state machines.
21. The examples look good and are a pleasure to read. This comes before how small they are: someone who knows the domain, but not the language, understands a program in one reading.
22. A file that is about one thing has no braces around it: a block's name alone on its line, such as `ui supper`, has the rest of the file.
23. A program can be split over files by topic, with each file using the others' names as they are, without a prefix.

## Mistakes

24. A mistake in a definition is reported when it loads, with its file and, where possible, its line: a check or mapping that names a kind, field, rule or child that the definition cannot have. A definition that may be right always loads. See [docs/definitions.md](docs/definitions.md#errors-in-a-definition).
25. A problem is reported once, where it is. What only follows from it, such as names from a file that could not be read, is not reported. A misspelled name comes with the one that was probably meant.
