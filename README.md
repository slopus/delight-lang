<p align="center">
  <img src="docs/images/logo.svg" alt="" width="160">
</p>

<h1 align="center">Delight</h1>

<p align="center">
  <b>Delight lets you create a small language for any domain and turns what you write in it into JSON.</b><br>
  Any platform can build from it, without writing a parser.
</p>

<p align="center">
  <a href="#say-what-you-mean">Why</a> ·
  <a href="#a-language-in-ten-lines">A language in ten lines</a> ·
  <a href="#install">Install</a> ·
  <a href="#a-first-file">A first file</a> ·
  <a href="#examples">Examples</a> ·
  <a href="#make-your-own-dsl">Make your own</a> ·
  <a href="#documentation">Documentation</a>
</p>

---

## Say what you mean

Every domain has its own way of talking. People who design an API talk about
endpoints and errors. People who ship a feature talk about who sees it, and
when. Those words are already a language. Delight makes them a real one.

You write what is true, in the words of the domain, one level above code.
Delight checks it and turns it into plain data. From there it can become
anything: an iOS app, a server, a client library, documentation, something
nobody has thought of yet.

> **Say it once, in its own words. Build it anywhere.**

What we believe:

1. **Every domain deserves its own language.** Things are clearest in the words
   made for them.
2. **Anyone can make a language.** A grammar and a page of YAML are enough to
   start.
3. **Meaning lasts.** Frameworks come and go. What your app *is* stays yours,
   written down in one place.
4. **Parse once, share with everyone.** Every language can read JSON, so every
   language can read yours.
5. **Simple travels far.** Delight describes *what* and leaves *how* to you, so
   the same words work on every platform.
6. **Small languages deserve great tools.** Each gets errors that point at the
   source, a formatter and highlighting, from its definition alone.

## A language in ten lines

Feature flags, in the words of feature flags:

```delight
use "./flags"

flags checkout {
  /// The new one-page checkout.
  flag onePage: Bool = false {
    when user.plan = "beta" then true
    when user.country = "NZ" then true
  }
}
```

This is the grammar that teaches Delight those words:

```
Flags <: Base {
  Flags = Flag*
  Flag = kw<"flag"> ident ":" Type "=" literal Rollout?
  Rollout = "{" Rule* "}"
  Rule = kw<"when"> qualified "=" Value kw<"then"> literal
}
```

A short [`dsl.yaml`](examples/flags/flags/dsl.yaml) beside it names the parts,
the rules and the colours. Out comes data, here the first rule:

```json
{ "kind": "rule", "attribute": "user.plan", "equals": "beta", "value": true }
```

Swift, Rust, a server or a shell script can act on that right away. The whole
thing is in [examples/flags](examples/flags).

## Install

Delight is one self-contained binary. Download it from this repository's
[**Releases**](https://github.com/slopus/delight-lang/releases/latest): there is
no installer, no Node and nothing else to install. **It is not on npm.**

| System | File |
|---|---|
| macOS, Apple silicon | `delight-darwin-arm64` |
| macOS, Intel | `delight-darwin-x64` |
| Linux, x64 | `delight-linux-x64` |
| Linux, ARM64 | `delight-linux-arm64` |
| Windows, x64 | `delight-win32-x64.exe` |

With the [GitHub CLI](https://cli.github.com/), on macOS or Linux (use your
system's file):

```sh
gh release download -R slopus/delight-lang -p delight-darwin-arm64 -O delight
chmod +x delight
sudo mv delight /usr/local/bin/
delight --version
```

On Windows, rename the file to `delight.exe` and put it in a folder on your `PATH`.

- **To update**, download the new file over the old one. **To uninstall**, delete it.
- Each release has a `SHA256SUMS` file to check the download against.
- The binaries are not signed yet. If macOS blocks one downloaded with a
  browser, run `xattr -d com.apple.quarantine delight`.
- On Linux the binary uses the system's glibc (2.17 or later), so it does not
  run on Alpine as it is.

## A first file

`app.delight` declares an API, and the state of an app that uses it:

```delight
use "delight/api"
use "delight/store"

api todos {
  base: "/v1"

  /// A thing to do.
  type Todo { id: String, title: String, done: Bool = false }

  event TodoUpdated "todo.updated": { todo: Todo }

  endpoint list: GET "/todos" { returns [Todo] }
  endpoint get: GET "/todos/{id}" { path id: String  returns Todo }
}

store app {
  lazy todos: [api.todos.Todo] from api.todos.list { key: id, stale: 30s, live: api.todos.TodoUpdated }
  lazy todo(id: String): api.todos.Todo from api.todos.get(id)

  screen TodoList { needs: todos }
  screen TodoDetail(id: String) { needs: todo(id), prefetch: todos }
}
```

```sh
delight format                          # lay out every file in this folder
delight verify                          # report every problem
delight generate app.delight            # the AST as JSON; --yaml for YAML
```

The AST of the `list` endpoint, for example:

```json
{
  "kind": "endpoint",
  "name": "list",
  "doc": null,
  "method": "GET",
  "path": "/todos",
  "params": [],
  "body": null,
  "returns": [
    {
      "kind": "returns",
      "doc": null,
      "status": 200,
      "stream": false,
      "type": { "kind": "list", "of": { "kind": "named", "name": "Todo", "args": [] } }
    }
  ],
  "errors": [],
  "settings": {}
}
```

The whole output of a file like this one is in [examples/todos](examples/todos).

## The DSLs

Two languages come with Delight, for the parts most apps share:

| Module | What it declares |
|---|---|
| [`delight/store`](dsl/store/README.md) | UI state and sync: local state and the actions that change it, data loaded when the app starts (eager), data synced when a screen opens or only on request (lazy), live updates, derived data, mutations and what they update, and what each screen needs. |
| [`delight/api`](dsl/api/README.md) | A JSON-over-HTTP API: types, enums, errors, endpoints, realtime events and their documentation. |

A program can use its own DSLs too: `use "./flags"` loads the definition in
that folder ([examples/flags](examples/flags)).

[happy/](happy/README.md) uses both DSLs at full size: every API Happy serves,
and the state of its desktop app on top of it.

## Examples

A language can be made for anything people have words for. This is from a messenger:

```delight
to send a message {
  works offline, waits up to 1 day
  failed "Not sent"
}
```

And this from the backend of a ticket shop:

```delight
all or nothing {
  needs Payments to take payment
  needs Seats to sell seats

  if one fails, undo all
  without an answer, refuse "Not sold. If you paid, you get it back."
}
```

Each example has its own language, a program in it, and the same thing written by hand in
TypeScript to compare it with.

| | |
|---|---|
| [App UI](examples/ui) | an app for a household's recipes, dinners and shopping |
| [State machines](examples/machine) | a video call, from dialling to hanging up |
| [Events and reducers](examples/events) | the shared money of a flat, with undo and offline changes |
| [Messenger](examples/chat) | chats that work offline and agree on every device |
| [AI agents](examples/agent) | a team that fixes and releases a website, with approvals and budgets |
| [Actors](examples/actors) | an online auction |
| [Distributed backend](examples/backend) | a ticket shop on two continents, on the day a big show goes on sale |
| [Durable workflows](examples/workflow) | moving house, from the first visit to the last bill |
| [Network protocol](examples/protocol) | people who write one document together |
| [Deckbuilder](examples/cards), [tower defense](examples/towers), [multiplayer arena](examples/arena) | three games, each in a language for its kind of game |

[**Making a language people enjoy**](docs/best-practices.md) draws the lessons together: how much
simpler it really is, which kind of language to choose, and when to write code instead.

## Make your own DSL

A definition is a folder: `dsl.yaml` maps the parse to an AST and declares the
checks, layout and colours, and an `.ohm` file is the grammar. Use it by its path:

```delight
use "./flags"
```

```sh
delight verify ./flags                  # check the definition itself
delight generate -o editor ./flags      # its tree-sitter grammar and highlighting
```

Start from [examples/flags](examples/flags) and
[docs/definitions.md](docs/definitions.md).

## How it works

1. **Host parse.** `src/host.ohm` reads `use` and `import` lines and blocks; a block body
   is text with balanced braces.
2. **Load definitions.** Each `use` loads a folder with `dsl.yaml` and a
   grammar extending `dsl/base/base.ohm`.
3. **Parse and lower.** Each body is matched with its module's grammar and
   turned into AST by the module's `ast` mapping.
4. **Check and link.** The module's `checks` report duplicates, unresolved
   names, mismatches and rule violations; dotted names such as
   `api.todos.Todo` resolve across blocks and
   imported files.
5. **Output.** One document: the files, each block's AST and every diagnostic.

## Documentation

- [Making a language people enjoy](docs/best-practices.md): best practices, from the examples
- [Writing a definition](docs/definitions.md): grammar, mapping, checks
- [Delight files and the output format](docs/output.md)
- [Highlighting](docs/highlighting.md), and the generated tree-sitter grammars
- [Formatting](docs/formatting.md)
- [Why Ohm](docs/grammar.md)
- [Releasing](docs/releasing.md)

## Layout

```
src/             the toolkit: host grammar, loader, lowering, checks, CLI (TypeScript)
dsl/base/        the grammar and mapping every DSL extends
dsl/store/       delight/store: store.ohm, dsl.yaml, README.md (the spec)
dsl/api/         delight/api: api.ohm, dsl.yaml, README.md (the spec)
happy/           Happy's API and its desktop app's state, in Delight
generator/       tree-sitter's parser generator (Rust), built into src/generator.wasm
scripts/         builds and tries the binary, builds generator.wasm
tree-sitter/     generated grammars and highlight queries, for editors
examples/        worked examples: a language, a program, its output, and the same by hand
test/            diagnostics, examples, happy/, the generated grammars and the binary
```

## Working on it

Node 24 or later runs the TypeScript directly.

```sh
npm install
npm run binary           # dist/delight, for this computer
npm run check            # typecheck, layout and tests
npm run format           # lay out examples/ and happy/
npm run generate         # regenerate tree-sitter/
npm run generator        # rebuild src/generator.wasm; needs Rust
npm run update-expect    # rewrite the examples' expected output
```

`node src/cli.ts` is the same program from source. Requirements are in
[INPUTS.md](INPUTS.md), and releases are described in
[docs/releasing.md](docs/releasing.md).
