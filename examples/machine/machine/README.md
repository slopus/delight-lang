# `machine`: statecharts

The states something can be in, and what moves it from one to another. A
program names the effects, activities and tasks it needs. What they do is up to
whoever implements it from the AST.

Definition: [dsl.yaml](dsl.yaml), grammar: [machine.ohm](machine.ohm). A
complete program: [call.delight](../call.delight).

```delight
use "./machine"

machine door {
  event push, lock(code: String), unlock(code: String)
  effect beep
  activity light

  state closed {
    on push -> open
    on lock(code) -> locked(code)
  }
  state open {
    while light
    after 10s do beep -> closed
  }
  state locked(code: String) {
    on push do beep
    on unlock -> closed
  }
}
```

## Declarations

They come in this order: declarations, the machine's own `on` lines, states.

| Declaration | Meaning |
|---|---|
| `type`, `enum` | Types for what states and events hold. A case is written `.lost`, without its enum, so its name is unique in the machine. |
| `event name(params), ...` | What the machine can be told. |
| `effect name(params), ...` | Something done at one moment, without an answer. |
| `activity name(params), ...` | Something that goes on until it is stopped, such as a sound. |
| `task name(params): Type, ...` | Something that takes time and ends as `ok`, with a result if it has a type, or `failed`. |
| `state name(params) { ... }` | A state and its context: the values it holds while it is active. |
| `final name(params) { enter ... }` | A state that ends what holds it. It has no way out. |
| `region name { ... }` | One of several parts of a state that are active together, each in one of its own states. |

A state holds nothing more, or states, or regions. Of several states exactly
one is active, and the first one written is where it starts.

## Inside a state

| Line | Meaning |
|---|---|
| `enter effect, ...` | Done when the state is entered. |
| `exit effect, ...` | Done when the state is left, whichever way. |
| `while activity` | Started on entry, stopped on leaving. |
| `run task { ok(result) ... failed ... }` | Started on entry, and cancelled on leaving. A result that comes later is ignored. |
| `run task retry 5 every 1s up to 8s { ... }` | After a failure, tried up to 5 more times. The wait starts at 1s and doubles, up to 8s. Without `up to` it stays the same. |
| `on event(names) ...` | When this event arrives. It names the parameters it uses, and may leave out the others. |
| `after 45s ...` | When the state has been active this long without being left. |
| `done ...` | When the inner state is `final`, or the state of every region is. |
| `stays` | Nothing in this state leads out of it, on purpose: an outer state does, or nothing ever does. |

What follows is `do effect, ...`, `-> state`, or both. `if` before it makes it
conditional: `if kbps < 150`, `if peer.muted`, `if not peer.muted`. The
comparisons are `=`, `!=`, `<`, `<=`, `>` and `>=`.

`-> state(args)` enters a state afresh. `-> back to state` enters it as it was
when last left, with everything inside it, or afresh the first time. What is
remembered is forgotten when the state around it is entered afresh.

An argument is `name: value`, or just `name` for `name: name`. A value is a
literal, a `.case`, or a name in scope with an optional path: `peer.name`. In
scope are the parameters of the state and of every state around it, and the
names bound by `on` or `ok`.

A target is a state inside this one, next to it, or next to a state around it.
A transition cannot name a state inside some other state.

## What happens, in order

1. An event goes to the innermost active states first, region by region in the
   order written. When one of them handles it, the states around them do not
   see it. The machine's own `on` lines come last. An event nobody handles is
   dropped.
2. In a state, the first `on` for the event whose `if` holds is taken. The same
   goes for `after`, `done`, `ok` and `failed`.
3. Its `do` effects happen. With a target, states are left up to the level where
   the target is, and the target is entered. This applies to a state that leads
   to itself, too.
4. States are left from the inside out, the last region first: tasks and timers
   are cancelled, activities stop in reverse order, then `exit` happens.
5. States are entered from the outside in, the first region first: `enter`,
   `while`, `after`, `run`, then what is inside.

## AST

Every key is always present. Durations are milliseconds.

```ts
type Machine = {
  kind: "machine";
  types: TypeDecl[]; enums: Enum[];
  events: Signature<"event">[]; effects: Signature<"effect">[];
  activities: Signature<"activity">[];
  tasks: (Signature<"task"> & { returns: Type | null })[];
  on: On[];
  initial: Initial; states: (State | Final)[];
}

type Signature<K> = { kind: K; name: string; doc: string | null; params: Param[] }
type Param = { kind: "param"; name: string; type: Type }
type Initial = { kind: "initial"; state: string }

type State = {
  kind: "state"; name: string; doc: string | null; params: Param[];
  stays: boolean;
  enter: Do[]; exit: Do[];
  while: { kind: "while"; activity: string; args: Args }[];
  run: Run[]; on: On[]; after: After[]; done: Done[];
  initial: Initial | null; states: (State | Final)[];   // null and [] without inner states
  regions: Region[];
}
type Final = { kind: "final"; name: string; doc: string | null; params: Param[]; enter: Do[] }
type Region = {
  kind: "region"; name: string; doc: string | null;
  initial: Initial; states: (State | Final)[];
}

type Run = {
  kind: "run"; task: string; args: Args;
  retry: { times: number; waitMs: number; maxWaitMs: number };   // times: 0 without `retry`
  ok: (Then & { kind: "ok"; result: Bind | null })[];
  failed: (Then & { kind: "failed" })[];
}
type On = Then & { kind: "on"; event: string; binds: Bind[] }
type After = Then & { kind: "after"; ms: number }
type Done = Then & { kind: "done" }
type Bind = { kind: "bind"; name: string }

type Then = { if: Condition | null; do: Do[]; to: Goto | null }   // to: null stays here
type Do = { kind: "do"; effect: string; args: Args }
type Goto = { kind: "goto"; state: string; args: Args; back: boolean }

type Condition =
  | Ref
  | { kind: "not"; of: Ref }
  | { kind: "compare"; left: Expr; op: "=" | "!=" | "<" | "<=" | ">" | ">="; right: Expr }

type Args = Record<string, Expr>
type Expr = string | number | boolean | null | Ref | { kind: "caseRef"; name: string }
type Ref = { kind: "ref"; name: string; path: string[] }   // `peer.name`: "peer", ["name"]
```

`Type` and `TypeDecl` are those of
[`delight/api`](../../../dsl/api/README.md#ast). `Enum` is too, except that its
members have the kind `case`.

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The text does not match the grammar. This includes a machine that starts in a `final` state, and a way out of a `final` state. |
| `unreachable` | error | No transition names a state, and it is not where its level starts. |
| `dead-end` | error | A state without inner states has no transition, is not `final` and does not say `stays`; or a state can finish and has no `done`, `on` or `after` that leads out. |
| `never-done` | error | A state has `done`, but no `final` state inside. |
| `outcome` | error | A `run` does not say what follows both `ok` and `failed`. |
| `ambiguous` | error | A state handles an event twice without an `if`, so the second is never taken. |
| `unresolved` | error | A state, event, effect, activity, task, case, type or name is not declared, or a target is inside another state. |
| `wrong-kind` | error | A name is something else, such as an event after `->`. |
| `arguments` | error | An argument is missing or unknown, or `on` names a parameter the event does not have. |
| `duplicate` | error | A name is declared twice in one place, or `stays` is said twice. |
| `duplicate-key` | error | An argument is given twice. |
| `unhandled` | warning | No state handles a declared event. |
| `unused` | warning | An effect, activity or task is declared and never used. |

### What the checks cannot see

The check language looks at one node, or at who refers to a name. It does not
follow a path of transitions or compare types, so these are not reported:

- **Islands.** Two states that lead only to each other count as reachable. So
  does a state that leads only to itself.
- **Loops with no way out.** A state counts as having a way out when any
  transition leaves it, even one back to itself.
- **A wrong `stays`.** Nothing checks that an outer state really leads out.
- **Types.** An argument's name is checked, its type is not. The same goes for
  `peer.nmae` and for comparing a number with text.
- **Guards.** `if` conditions that overlap, leave a gap or can never hold; an
  `on` with an `if` after one without; several unconditional `after`, `done`,
  `ok` or `failed` lines in one place.
- **Missed events.** `unhandled` means no state handles an event. That one
  state ignores it may be right or wrong, and only a person can tell.

An implementor has the whole graph and can report the first three in a few
lines.
