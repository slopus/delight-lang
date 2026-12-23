# Tracker

The backend of an issue tracker, defined in [55 lines](tracker.delight): its
tables, its rules, who may do what, and how an issue moves. A
[generator](generator) makes the types, the SQL schema, the HTTP service and its
client from them ([generated/tracker.ts](generated/tracker.ts)).

```delight
entity Issue with Stamped, Authored derive history, trash {
  project: Project fixed cascade
  title: String length(1, 200)
  status: Status = open
  estimate: Int? range(1, 100)

  index project, status

  flow status {
    start: open -> active
    finish: active -> done
    reopen: active | done -> open
  }

  allow read: admin | member | guest
  allow create, start, finish, reopen: admin | member
  allow update, delete: admin | author
}
```

[by-hand/](by-hand) is the same service written by hand, on the same
[runtime](generator/runtime.ts). [The same tests](tracker.test.ts) run on both.

## Size

<!-- size -->
| | Lines | Tokens |
|---|---:|---:|
| **By hand** | 380 | 3951 |
| **Delight, everything** | 435 | 7150 |
| · the program | 55 | 316 |
| · the DSL, written once | 76 | 773 |
| · the generator, written once | 304 | 6061 |
| The runtime, which both use | 155 | 2136 |

| Entities | 4 | 5 | 10 | 20 | 50 |
|---|---:|---:|---:|---:|---:|
| By hand, lines | 380 | 435 | 710 | 1260 | 2910 |
| Delight, everything, lines | 435 | 443 | 483 | 563 | 803 |
| **By hand / Delight** | 0.9x | 1.0x | 1.5x | 2.2x | 3.6x |
| By hand, tokens | 3951 | 4466 | 7041 | 12191 | 27641 |
| Delight, everything, tokens | 7150 | 7197 | 7432 | 7902 | 9312 |
| **By hand / Delight** | 0.6x | 0.6x | 0.9x | 1.5x | 3.0x |
<!-- /size -->

For this one small service, Delight with its generator is the larger one. The
generator is written once: it breaks even at 6 entities in lines and at 11 in
tokens, or with the second service that uses it. The
second table takes the entity in "An entity" below as the size of each new one:
an estimate, as real entities differ.

## Changes

After the first version, this is what each change costs. All four are really made
to both versions, and tested ([compare/changes.ts](compare/changes.ts)).

<!-- changes -->
| Change | By hand: places | lines | tokens | Delight: places | lines | tokens |
|---|---:|---:|---:|---:|---:|---:|
| A column: when an issue is due | 4 in 3 files | 4 | 37 | 1 in 1 file | 1 | 4 |
| A state: an active issue can be blocked | 4 in 4 files | 6 | 52 | 3 in 1 file | 4 | 16 |
| Behaviour: comments keep a history and have a trash | 12 in 4 files | 48 | 446 | 1 in 1 file | 1 | 4 |
| An entity: labels of a project | 7 in 4 files | 56 | 515 | 1 in 1 file | 8 | 47 |
<!-- /changes -->

## Mistakes

The same mistakes are put into both versions, one at a time
([compare/mistakes.ts](compare/mistakes.ts)). "Found" is before anything runs.

<!-- mistakes -->
| Mistake | By hand, `tsc` | In Delight, `verify` and the generator |
|---|---|---|
| A type is misspelled | found | found |
| A step goes to a state that does not exist | found | found |
| A default is not one of the values | **missed** | found |
| A rule for text is on a number | **missed** | found |
| An index is on a column that does not exist | **missed** | found |
| A permission names a role that does not exist | **missed** | found |
| A permission names an owner's column that does not exist | **missed** | found |
| No step leaves a state | **missed** | found |
| A step has no permission | **missed** | found |
| An action has no permission | **missed** | cannot be written: an action without `allow` has no route |
| A change is not in the history | **missed** | cannot be written: `derive history` covers every action |
| A list shows what is in the trash | **missed** | cannot be written: `derive trash` covers every query |
| A change does not set when it was made | **missed** | cannot be written: `touch` is on the column |
| A reference is not checked | **missed** | cannot be written: its type is the entity |
| A column is not in the table | **missed** | cannot be written: a column is written once |
| A column is not read from the row | found | cannot be written: a column is written once |
| A value is read from another column | **missed** | cannot be written: a column is written once |
| A value is missing in the database | **missed** | cannot be written: an enum is written once |
| The client calls a path the server does not have | **missed** | cannot be written: the path comes from the name |
| The wrong role is allowed | **missed** | **missed** |
| A limit is wrong | **missed** | **missed** |
| A column can be changed that should not | **missed** | **missed** |
| **Missed, of 22** | **19** | **3** (9 found, 10 cannot be written) |
<!-- /mistakes -->

What this does not say:

- We chose the mistakes, so the counts show which kinds are found, not how often
  people make them.
- Good tests find many of the mistakes in the code by hand, and so would a
  library that types its SQL. Both have to be there, for each entity.
- Nothing knows what you meant. A wrong limit is wrong in both.
- A mistake in the generator is in every entity. It is also fixed in one place.

## Definitions made from definitions

`derive history, trash` runs two functions of
[generator/derive.ts](generator/derive.ts) on the entity. One adds an entity, the
other a column and an action:

```ts
export const trash: Derive = (entity) => {
  entity.trash = true;
  entity.columns.push({ name: 'deletedAt', type: { is: 'Timestamp' }, optional: true, hidden: true });
  entity.allow.set('restore', entity.allow.get('delete')!);
};
```

What they make is checked and generated like anything written in the file: its
table, its routes, its client. There are three ways to go further:

- **A mixin**, in the program: columns that several entities have.
- **A derive**, in TypeScript: `generate(output, { pins })` adds one without a
  change to the generator, and `derive pins` then uses it. A
  [test](tracker.test.ts) adds this one: anyone who may read an issue can pin it.
- **A target**: `generate(output, {}, target)` makes something else from the same
  model, such as documentation or a client in Swift.

What a derive cannot do is change how the service behaves in a way the model does
not know. `trash` needed a few lines in [emit.ts](generator/emit.ts) for that.

## Run it

```sh
npm run examples                             # makes the code and these numbers again
node --test examples/tracker/tracker.test.ts
```

The service needs only Node: it is a function from a `Request` to a `Response`,
on `node:sqlite`.
