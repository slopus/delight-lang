# `protocol`: what two sides of a connection say

A client and a server share one connection. A program says what each may say, in
which stage, and what the other can rely on. The language promises the rest once,
for every program: numbering, confirming, sending again, waiting in line,
continuing after a lost connection. [What a program can count on](#what-a-program-can-count-on)
is that promise, and [On the wire](#on-the-wire) is its form in bytes.

Definition: [dsl.yaml](dsl.yaml), grammar: [protocol.ohm](protocol.ohm). A
complete program: [document.delight](../document.delight).

```delight
use "./protocol"

protocol thermostat

stage running {
  client may ask to {
    set the target
    stop -> closed
  }

  server may send {
    temperature
  }
}

request set the target {
  1 degrees is a whole number

  answer within 5 seconds
  errors {
    1 too hot
  }
}

request stop {
  answer within 5 seconds
  cannot fail
}

message temperature {
  1 degrees is a whole number

  only the latest matters
  at most 2 per second
}

numbers on the wire {
  1 set the target
  2 stop
  3 temperature
}
```

A real program also has a `connection`, and says what happens when it is lost
and when the other side breaks the rules.

## Names

A name is one or more words on one line, with one space between them: `sign in`,
`someone's cursor`. The name of a field ends before `is`, and the name of a thing
before `has`, so those cannot contain that word.

A program may be split over files that `import` each other. They share the names
of stages, requests, messages and things.

## Stages

| Line | Meaning |
|---|---|
| `stage live { ... }` | Both sides are in one stage at a time. The first one written is where they start. |
| `client may ask to { ... }` | The requests this side may make here. Also `server may ask to`. |
| `client may send { ... }` | The messages this side may send here. Also `server may send`. |
| `sign in -> signed in` | After a request: when it succeeds, both sides move to that stage. After a message: when it is sent and when it arrives. |
| `closes after 10 seconds in this stage` | The most time a stage may last, whatever happens in it. Time leads nowhere else, because the clocks of the two sides differ. |

`closed` is always there. It means that the connection is over. Stages come before
everything else in a file.

## Requests

| Line | Meaning |
|---|---|
| `1 token is text, at most 2000 characters` | A field. See [Fields](#fields). |
| `answer within 5 seconds { ... }` | What comes back, and when it is late. Without fields, leave the braces out. |
| `answer in parts, each within 5 seconds { ... }` | Any number of answers with these fields, and then an end. |
| `pause after 8 unread parts` | The answerer waits while the asker has this many parts it has not read. |
| `errors { 1 wrong token }` | The ways it can fail. `1 wrong token -> closed` moves both sides to a stage. |
| `cannot fail` | It has no errors, on purpose. |
| `is sent before others`, `is sent after others` | Its place in line, and that of its answers. |

## Messages

| Line | Meaning |
|---|---|
| `every one arrives, in order` | Each one, once, in the order sent. It waits while the connection is lost. |
| `only the latest matters` | A newer one replaces an older one. The last one always arrives. `, for each person id`: the latest for each value of that field. |
| `some may be lost` | Sent once. Left out when the connection is lost or the limit is reached. Never arrives twice. |
| `at most 20 per second` | The sender keeps to this. The first kind waits, the second is replaced, the third is left out. It holds for the message as a whole, not for each value. |
| `is sent before others`, `is sent after others` | Its place in line. Only for messages that all arrive, since the others do not wait in line. |
| `new in version 2` | Left out, without a word to the program, when the two sides speak an older version. |

## Fields

| Form | Meaning |
|---|---|
| `1 version is a whole number` | From 0 to 9,007,199,254,740,991. |
| `1 name is text, at most 80 characters` | Characters are Unicode code points. |
| `1 active is yes or no` | |
| `1 owner is a person` | A thing that is declared with `a person has { ... }`. |
| `1 everyone is a list, each a person, at most 200` | Each may be any of the above. The last number is the most items. |
| `..., optional` | It may be missing. |
| `..., new in version 2` | An older sender does not know it, so whoever reads it must expect it to be missing, whatever `optional` says. |
| `number 3 is no longer used` | It had a meaning once, and never gets another. Also for errors and on the wire. |

Names can change at any time. Numbers cannot: they are what is sent.

## The connection

| Line | Meaning |
|---|---|
| `speaks versions 1 to 2` | Or `speaks version 1`. Both sides use the highest that both speak. |
| `at most 500 kilobytes in a message` | The whole frame. A kilobyte is 1,000 bytes. |
| `at most 64 messages unconfirmed` | A side that has sent this many stops until some are confirmed. Only what travels in order counts. |
| `sign of life every 15 seconds` | A side that has sent nothing for this long sends a sign of life. |
| `lost after 3 missed signs of life` | After three times 15 seconds without hearing anything, the connection is lost. |

`when the connection is lost` has these parts, in this order:

| Line | Meaning |
|---|---|
| `client tries again { ... }` | `after 1 second, doubling up to 30 seconds` is the wait before each try. `up to 50 percent sooner, at random` takes a random share, from none to 50 percent, off each wait. `at most 20 times` counts tries in a row; then the client goes to `closed`. The very first connection is made at once and does not count. |
| `both sides continue where they stopped { ... }` | For this long after the server notices the loss. A side that has more than this many frames waiting or unconfirmed starts over at any time; all that travels in order counts. |
| `otherwise, both sides start over` | A new session, in the first stage. |

`when the other side breaks the rules` names each of six rules under `ignore` or
`close the connection for good`. Ignored means that the message is dropped, and still confirmed, or it would come again. When unknown messages are ignored, an unknown request is answered with error 0.

| Rule | Broken by |
|---|---|
| `unknown message` | A frame, message or request with a number that means nothing here, or an answer that fits no open request. |
| `unreadable message` | Bytes that do not follow [On the wire](#on-the-wire), a missing field, text or a list that is too long, a message in the wrong kind of frame, or a request with the number of one that is still open. |
| `message too large` | A frame over the size. |
| `message in the wrong stage` | See [Changing stage](#changing-stage). |
| `too many messages per second` | See [Limits](#limits). |
| `too many parts unread` | More than the asker has room for. |

## What a program can count on

### Two ways to travel

1. **In order.** Messages of which every one arrives, requests, answers, parts, ends,
   errors and notes of what was read. Each side numbers what it sends this way: 1, 2, 3.
   That number is its *place*. The receiver handles each place once, in order, and
   keeps what comes early. It drops places further ahead than the other side may have unconfirmed.
2. **Loose.** The other messages. Each side has one more count, also from 1, for all of these together. The
   receiver drops one that is not newer than the newest it has had of the same message,
   and of the same value when it is `for each` one. So a late one is never shown over a
   newer one.

After every frame that has a place, the receiver confirms the last place up to which it
has everything. It confirms a loose message of which the latest matters by its own
number, also when it drops it as old. What is not confirmed is sent again every second,
the latest ones too. This works on a link that loses, repeats or reorders frames, and
costs little on one that does not.

### Waiting in line

What travels in order waits in a line, until there is room among the unconfirmed. The next
to go is the first of those `sent before others`, then the first of the rest, then
the first of those `sent after others`. A message that has reached its limit per second
is passed over. Two messages of the same name never pass each other.
Loose messages do not wait in this line, and go before it.

**Whatever changes the stage passes nothing, and nothing passes it.** It goes when all that
was in line before it has gone. This holds for a request that may change it, too.

### Requests

- The clock of a request starts when it is sent. For parts it starts again with each part that
  arrives or is read, and stands still while the answerer has to pause.
- When it runs out, the request fails as *late*. Parts that have arrived can still be read first. An answer that comes later still
  changes the stage, but nobody is told of it.
- The asker says how many parts it has read each time one is read. When its program stops reading,
  or has been told that the request is late, it throws the rest away and counts it as read.
  These notes have the place in line of the request. One for a request that is over is ignored.
- An answerer that does not know the request, or fails in a way the program does not name,
  sends error 0. So does one whose program gives an answer that may not be sent. An asker treats an error it does not know the same way: the request *failed*.

### Changing stage

- The answerer decides about a request: both sides move with its answer, or with the
  end of its parts. The sender decides about a message. The one who decides moves as soon as it is in line.
- After asking something that may change the stage, by success or by an error, a side sends and
  asks nothing until it has the answer, even when that is late. Its program is told so when it tries.
- Each side counts the stages it has been in, starting at 1. Every message carries the
  count of its sender when it joined the line; what changes the stage carries the count before the change. In order, a lower count than the receiver's means that it crossed a change of
  stage, and it is dropped. The same count but not allowed there, or a higher one,
  breaks the rules.
- A loose message with another count is dropped and not confirmed. One with the same count that is
  not allowed there breaks the rules.
- Leaving a stage ends what is open in it. Other requests fail as *stopped*, and the
  answerer stops working on them. Loose messages that are waiting are forgotten.
- A side that reaches `closed` with a request or a message still sends what is in line, and
  closes the link when all of it is confirmed. When the link is lost before that, a client is finished,
  and a server keeps the session as after any loss.
- When the time of a stage runs out, the side that notices first says goodbye and closes the
  link at once. What was in line is not sent.

### Limits

- The sender keeps to `at most 20 per second` in any one second. Sending again does not count.
- A network delivers in bursts, so the receiver allows more. The rule is broken when more arrive
  within 10 seconds than could be sent in 10 seconds plus the time after which a
  connection is lost. With 20 per second and 45 seconds that is 1,100. Repeats do not count.
- A side does not send what is too large or not allowed. Its program is told at once.

### When the connection is lost

1. Each side notices when the link closes, or when it has heard nothing for too long.
2. The clocks of requests and of the stage stop. They start from zero when the
   connection is back.
3. The program may go on. What must arrive waits, the latest replaces the one before it, and
   what may be lost is left out.
4. The client opens a new link, says which session it had and the last place it has. The
   server answers in the same way. What the other side has is confirmed, and the rest
   is sent again.
5. When the server no longer has the session, or a side has more waiting than allowed, both start over:
   the client says hello without a session, or the server welcomes it to a new one.
   Open requests fail as *lost*. The program gets back the messages that were
   not confirmed, of the kind that always arrives. Some of them may have arrived.

A try that ends without a welcome counts as failed. A welcome sets the count of tries back
to zero. After *closed* a client never tries again.

### What the programs are told

- A message or a request, when its turn comes. A request, in the end: its answer, an error of its own,
  or *failed*, *late*, *stopped* or *lost*.
- A stage, each time a request or a message leads to it. Open requests fail before that.
- That it started over, at the client, with what was not confirmed. The server's program sees a new
  client, and is told about the old one when the time to continue is over.
- That it is over, once, and why: *finished*, *broken*, *no common version* and *time up* at either side,
  *unreachable* at the client, *lost* at the server. Open requests fail as *stopped*, or as *lost* when the
  server is unreachable.

### Which rule is broken

A receiver checks in this order, and stops at the first that fails: the size, the header, the count of
stages, the number, whether it is allowed in this stage, the kind of frame, the body, the limit per second.

## On the wire

Each frame is one message of the link, such as a WebSocket message. It starts with its type,
as a number, and then has fields.

| Value | Bytes |
|---|---|
| number | Seven bits in each byte, the lowest first. The high bit says that more follow. |
| text | UTF-8. |
| yes or no | One byte, 1 or 0. |
| thing, body | Its fields, in any order. Each is its number, its length in bytes (both as a number) and its value. A field that is missing is not written. The header's body is written even when it has no fields. |
| list | Each item as its length in bytes and its value. |

A reader skips fields it does not know. So a new field, optional or `new in` a version, never
breaks an older reader. When a field comes twice, the last one counts. Unreadable are a number over the
maximum, a value that is cut off or has bytes left over, a yes or no that is neither, and text that is not UTF-8.

The header of a frame has these fields:

| | Field | |
|---|---|---|
| 1 | place | a number |
| 2 | stage | a number, the count of stages |
| 3 | number | a number |
| 4 | body | the fields of the message, request, answer or part |
| 5 | request | a number that the asker chose, new for each request |
| 6 | session | text, at most 100 characters |
| 7 | lowest version | a number |
| 8 | version | a number |
| 9 | continued | yes or no |

| Type | Frame | Header |
|---|---|---|
| 1 | hello | place: the last it has, or 0; session, if it had one; lowest version; version: the highest |
| 2 | welcome | place: the last it has; session; version: the one to use; continued |
| 3 | sign of life | |
| 4 | confirm | place: has all up to here |
| 5 | seen | place: of the loose message that arrived |
| 6 | goodbye | number: why |
| 7 | loose message | place, stage, number, body |
| 8 | message | place, stage, number, body |
| 9 | request | place, stage, number, body, request |
| 10 | answer | place, stage, body, request |
| 11 | part | place, stage, body, request |
| 12 | end of parts | place, stage, request |
| 13 | error | place, stage, number, request |
| 14 | read | place, stage, number: parts read so far; request |

- The client says hello as soon as the link is open, and again every second until it is
  welcomed. Until then it ignores everything but welcome and goodbye. The server answers every hello on
  a link in the same way. Anything else before the first hello is a message in the wrong stage.
- A session is a name that the server chooses and nobody can guess. A new link for a
  session replaces the one before.
- Goodbye says that the connection is over for good, and then the link is closed. The numbers are 1 to 6
  for the six rules in the order of the table above, 7 when there is no version both
  speak, and 8 when the time of a stage is up. It may get lost. The client then finds that its session is gone, and starts over.

## AST

Every key is always present. Times are milliseconds. A program over several files has one block
for each, and each part is in one of them.

```ts
type Protocol = {
  kind: "protocol";
  initial: { kind: "initial"; stage: string } | null;   // null and [] in a file without stages
  stages: Stage[]; requests: Request[]; messages: Message[]; things: Thing[];
  connection: Connection | null; lost: Lost | null; broken: Broken | null; numbers: Numbers | null;
}

type Stage = {
  kind: "stage"; name: string; doc: string | null;
  client: May<"clientMay">; server: May<"serverMay">;
  closesAfterMs: number | null;
}
type May<K> = {
  kind: K;
  ask: { kind: "ask"; request: string; to: Goto | null }[];
  send: { kind: "send"; message: string; to: Goto | null }[];
}
type Goto = { kind: "goto"; stage: string }              // "closed", or one that is declared

type Request = Fields & {
  kind: "request"; name: string; doc: string | null;
  answer: Fields & { kind: "answer"; withinMs: number; inParts: boolean };
  pauseAfter: number | null;                             // a number when in parts
  errors: { kind: "errors"; errors: Error[]; retired: Retired[] } | null;
  cannotFail: boolean;
  priority: Priority;
}
type Error = { kind: "error"; number: number; name: string; to: Goto | null }
type Priority = "first" | "normal" | "last"

type Message = Fields & {
  kind: "message"; name: string; doc: string | null;
  delivery: { kind: "delivery"; arrives: "all" | "latest" | "some"; forEach: string | null };
  perSecond: number | null; priority: Priority;
  since: number;                                         // 1 without `new in version`
}

type Thing = Fields & { kind: "thing"; name: string; doc: string | null }
type Fields = { fields: Field[]; retired: Retired[] }
type Field = { kind: "field"; number: number; name: string; type: Type; optional: boolean; since: number }
type Retired = { kind: "retired"; number: number }
type Type =
  | { kind: "wholeNumber" } | { kind: "yesOrNo" }
  | { kind: "text"; max: number }
  | { kind: "thingUse"; thing: string }
  | { kind: "list"; each: Type; max: number }

type Connection = {
  kind: "connection"; versions: { lowest: number; highest: number };
  maxKilobytes: number; maxUnconfirmed: number; aliveMs: number; missed: number;
}
type Lost = {
  kind: "lost";
  tryAgain: {
    kind: "tryAgain"; waitMs: number; maxWaitMs: number;  // equal unless `doubling`
    percentSooner: number | null; times: number;
  };
  resume: { kind: "resume"; withinMs: number; maxWaiting: number };
}
type Broken = { kind: "broken"; ignore: Breach[]; close: Breach[] }
type Breach = { kind: "breach"; rule: string }           // one of the six, as written
type Numbers = { kind: "numbers"; numbers: { kind: "wireNumber"; number: number; name: string }[]; retired: Retired[] }
```

## Diagnostics

| Code | Severity | When |
|---|---|---|
| `syntax` | error | The text does not match the grammar. |
| `no-answer` | error | A request does not say what comes back, and when. |
| `no-errors` | error | A request has no errors and does not say `cannot fail`. |
| `no-pause` | error | A request is answered in parts, and nothing slows them down. |
| `no-promise` | error | A message does not say what its receiver can rely on. |
| `no-rate` | error | A client may send a message without a limit per second. |
| `no-size` | error | Text or a list has no limit. |
| `never-sent`, `never-asked` | error | No stage allows a message or a request. |
| `dead-end` | error | Nothing leads out of a stage. |
| `unreachable` | error | Nothing leads to a stage. |
| `two-deciders` | error | Both sides can end a stage, so they could end up in different ones. |
| `closed` | error | A stage is named `closed`. |
| `uncertain-stage` | error | A message leads to another stage, but may be lost, replaced or unknown to an older version. |
| `no-number` | error | A request or message has no number on the wire. |
| `number-reused` | error | A number is used twice in one place, or again after `no longer used`. |
| `number-reserved` | error | A number is 0. |
| `no-limit` | error | The client would try again for ever. |
| `no-wait` | error | The client would try again without waiting. |
| `no-jitter` | warning | All clients would come back at the same moment. |
| `no-reaction` | error | One of the six rules is missing. |
| `may-be-missing` | error | `for each` uses a field that may be missing. |
| `contradiction` | error | Two lines do not go together: errors and `cannot fail`, a pause without parts, a place in line for a message that does not wait. |
| `unresolved`, `wrong-kind` | error | A name is not declared, or is something else. |
| `duplicate` | error | A name is declared twice in one place, or a line is given twice. |
| `unused` | warning | A thing is declared and never used. |

### What the checks cannot see

A check looks at one node, or at who refers to a name. It cannot count, add up or follow a path:

- **A missing part of the program.** A file does not know whether another has the `connection`.
  An implementor should refuse a program without one, or without the parts that follow it.
- **Sizes that do not fit.** A text of a million characters in a message of 500 kilobytes.
- **Stages with a way out that only leads back.** Two stages that lead to each other count as fine.
- **An error that decides for the wrong side.** `two-deciders` looks at the stage, not at the
  errors of its requests.
- **A version that does not exist.** `new in version 9` when the connection speaks 1 to 2.
- **Too many requests.** A request has no limit per second. Whoever answers must protect itself.
- **What has changed since the last release.** Whether a number still means what it meant
  can only be seen by comparing two versions of the program.
