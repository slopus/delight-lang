# `acme/ui`

What an app shows, and what a person can do with it. A program names the things
an app is about, and says how each is shown: as a row, in a list, on its own page
and in a form. How that looks and works on a platform is up to whoever implements
it from the AST.

Definition: [dsl.yaml](dsl.yaml), grammar: [ui.ohm](ui.ohm). A complete program
starts at [app.delight](../app.delight).

```delight
use "./ui"

ui notes {
  tabs {
    Notes
  }

  screen Notes {
    icon book

    main button "New note" adds a note

    list notes {
      title "All notes"
      holds every note

      loading "Loading your notes"
      failed "Your notes did not load"
      empty "No notes yet"
    }
  }

  each note {
    title name
    opens the note
  }

  page for a note {
    title name
    bullets lines

    button "Edit" edits this note

    loading "Opening the note"
    failed "The note did not load"
    gone "This note was deleted"
  }

  form for a note {
    title "New note"
    title when editing "Edit note"

    ask name
    ask lines

    save "Save"
    failed "The note was not saved"
  }

  thing note {
    name is text
    lines are lines
  }

  on a phone {
    tabs at the bottom
    pages cover the screen
    forms slide up
    cards in a column
  }

  on a desktop {
    tabs at the side
    pages beside the screen
    forms in a dialog
    cards in a grid
  }

  colours light {
    accent "#A63C12"
    danger "#B3261E"
    text "#231A16"
    muted "#6B5A52"
    surface "#FFF8F5"
  }

  colours dark {
    accent "#FFB59A"
    danger "#F2B8B5"
    text "#F1DFD8"
    muted "#BFA9A0"
    surface "#1A110E"
  }

  spacing 8
  corners 12
}
```

A statement is a word, then what it is about. Text that people read is in
quotes, one per line. A `{ block }` adds details to the line before it.

A program can be several files, one per topic. They import each other and see
each other's names. Exactly one of them has the `tabs`; it stands for the app.

## What a program can count on

These hold for every program, so none of them is written in one.

1. **Data comes in by name, actions go out.** A list reads the data of its own
   name, already narrowed down to what it `holds`. A page reads one thing by its
   `id`. Data is loading, failed or ready. The UI changes nothing itself: it
   asks for a thing to be saved, changed or deleted, and shows the data it gets
   next.
2. **A failed view offers to try again.**
3. **`opens the recipe`** opens the page of this recipe or, on another thing,
   of its field named `recipe`.
4. **`adds a recipe` opens the form** with every field at its start.
   `with this recipe` fills in the new thing's field of that name. `edits this
   recipe` opens the same form with this one in it.
5. **A field must be filled in** unless it is optional. Mistakes show after the
   first try to save. When saving fails, the form says so and keeps what was
   typed. When it works, the form closes.
6. **A switch flips at once**, and flips back when changing it fails.
7. **Each tab remembers its open page.** Deleting a thing closes its pages in
   every tab.
8. **Everything has a name that can be read out**: a button by its text, a
   switch and a picture by the label of their field. In a row the thing's title
   is added: "Bought: Flour".
9. **Search and filter work together.** A thing matches a filter when it has the
   chosen option; one option is chosen at a time.

## The app

| Statement | Meaning |
|---|---|
| `tabs { A B }` | The screens with a tab, in this order. |
| `on a phone { }`, `on a desktop { }` | How everything adapts. `tabs at the bottom` or `at the side`. `pages cover the screen` or `beside the screen`. `forms slide up` or `in a dialog`. `cards in a column` or `in a grid`. |
| `colours light { }`, `colours dark { }` | The only colours: `accent`, `danger`, `text`, `muted` and `surface`, each `"#RRGGBB"`. |
| `spacing 8`, `corners 12` | The step all distances are made of, and the radius of corners, in points. |

## Screens and lists

| Statement | Meaning |
|---|---|
| `screen Name { }` | A place in the app. Its title is its name in words (`MyPlan` is "My plan") unless `title "…"` gives another. It has an `icon`, buttons and lists, shown in the order written. |
| `show name` | The list of that name, which is declared elsewhere. |
| `list name { }` | Many things together. On a screen, it is shown there. |
| `holds every recipe` | What is in it. `holds every favourite recipe` takes those whose yes or no field `favourite` is yes. |
| `where day is today` | Only those. Also `is in the next 7 days`, today included, and `is` an option of a choice. `and` adds a condition that must hold too. |
| `show as cards` | As cards. Without it, as rows. |
| `search in name, lines` | A search box that looks through these fields. |
| `filter by tags` | A choice of one option to narrow the list down to. |
| `group by day` | Things with the same value together, under it as a heading. |

What a list or page shows when there is no data:

| Statement | On | When |
|---|---|---|
| `loading "…"` | list, page | It loads. A placeholder is drawn and this is read out. |
| `failed "…"` | list, page | It could not load. |
| `empty "…" { }` | list | There is nothing in it. |
| `no match "…" { }` | list | Search or filter leave nothing. |
| `gone "…"` | page | The thing no longer exists. |

`empty` and `no match` take a `hint "…"` and a button.

## One thing

| Statement | Meaning |
|---|---|
| `each recipe { }` | A recipe in a list, any list: `picture`, `title`, `detail`, switches, buttons, and what a press `opens`. Its title is also what a recipe is called elsewhere. |
| `page for a recipe { }` | One recipe, in the order written. |
| `title name`, `picture photo` | That field as the title, or as a picture. |
| `detail "{minutes} · serves {serves}"` | A line of text with fields in it: "25 min · serves 4". `detail amount` is just that field. |
| `facts minutes, serves` | Each field with its label. An empty one is left out. |
| `bullets lines`, `numbered steps` | A field with several values, as a list. |
| `switch favourite` | Changes a yes or no field. |

## Buttons

| Statement | Meaning |
|---|---|
| `button "Text" opens Name` | Goes to a screen; in a row or page also to a page. |
| `button "Text" adds a recipe` | Opens the form for a new one, `{ with this recipe }` to start from this one. |
| `button "Text" edits this recipe` | Opens the form for this one. |
| `button "Text" deletes this recipe { }` | Deletes it. Also `deletes every item` and `deletes every bought item`. |
| `main button …` | The one that matters most here. |

`adds`, `edits` and `deletes` bring an icon of their own; `icon name` picks
another. Deleting takes `confirm "…" { hint "…" }`, a question that the same
button text answers, or `without asking`. A button that asks is drawn in the
`danger` colour, unless it is the main one. `failed "…"` tells people that it did
not work, `done "…"` that it did.

## Forms

`form for a recipe { }` makes a recipe and edits one. `title "…"` and `title when
editing "…"` name it. `ask field` asks for a field, in the order written. `save
"…"` is its button, with `done` and `failed`. `unsaved "…"` is asked before
changes are thrown away.

## Things

`thing recipe { }` lists what a recipe is made of. Every thing also has an `id`.

| Field | Details in its block |
|---|---|
| `name is text` | `at most 80 characters`, `starts with "…"` |
| `minutes is a number` | `from 1 to 600`, `unit "min"`, `starts with 30` |
| `favourite is yes or no` | `starts with no`, `icon`, and what its switch says: `failed "…"`, `done "…"` |
| `day is a date`, `photo is a picture` | |
| `aisle is one of { }` | The options, each a name and, when it reads differently, a text: `other "Everything else"`. `starts with other` |
| `tags are any of { }` | The options; any number of them, or none |
| `steps are lines` | Several texts, one per line. `at most 40 lines` |
| `recipe is picked from recipes` | One of what that list shows |

`, optional` after the type lets a field stay empty. Every field takes a
`label "…"`; without one, its label is its name in words. A new thing starts with
nothing in a field that has no `starts with`.

Wording that is the same everywhere, such as "Try again", "Cancel" and "Name is
needed", and how dates are written, belongs to the implementor.

## AST

Every key is always present; what is not given is `null` or `[]`. What the page
leaves to be understood, such as a label, is written out.

```ts
type Ui = {
  kind: "ui";
  tabs: string[] | null; phone: Layout | null; desktop: Layout | null;   // set in the app's own file
  light: Colours | null; dark: Colours | null; spacing: number | null; corners: number | null;
  screens: Screen[]; lists: List[]; rows: Row[]; pages: Page[]; forms: Form[]; things: Thing[];
}
type Layout = {
  kind: "layout"; tabs: "bottom" | "side"; pages: "cover" | "beside";
  forms: "sheet" | "dialog"; cards: "column" | "grid";
}
type Colours = { kind: "colours" } & Record<"accent" | "danger" | "text" | "muted" | "surface", string>;

type Screen = {
  kind: "screen"; name: string; doc: string | null; title: string; icon: string;
  body: (Button | { kind: "show"; name: string; list: List | null })[];   // `list` when it is declared here
}
type List = {
  kind: "list"; name: string; doc: string | null; title: string; thing: string;
  where: Condition[]; as: "rows" | "cards";
  search: string[]; filter: string | null; group: string | null;
  loading: string; failed: string; empty: Message; noMatch: Message | null;
}
type Condition = { kind: "condition"; field: string } & (
  | { is: "today"; value: null }
  | { is: "nextDays"; value: number }
  | { is: "choice"; value: string }
  | { is: "yesOrNo"; value: true }
);
type Message = { kind: "message"; title: string; hint: string | null; button: Button | null };

type Row = {
  kind: "row"; thing: string; doc: string | null;
  picture: string | null; title: string; detail: (string | { kind: "fieldName"; name: string })[];
  opens: string | null; controls: (Switch | Button)[];
}
type Page = {
  kind: "page"; thing: string; doc: string | null;
  body: (
    | { kind: "titleField" | "picture" | "bullets" | "numbered"; field: string }
    | { kind: "facts"; fields: string[] }
    | Switch | Button
  )[];
  loading: string; failed: string; gone: string;
}
type Switch = { kind: "switch"; field: string };
type Button = {
  kind: "button"; label: string; emphasis: "main" | "normal"; icon: string | null;
  // One of these four.
  opens: string | null;
  adds: { kind: "add"; thing: string; with: string | null } | null;
  edits: { kind: "edit"; thing: string } | null;
  deletes: {
    kind: "delete"; thing: string; every: boolean; where: Condition | null;
    confirm: { title: string; hint: string | null } | null; withoutAsking: boolean;
    done: string | null; failed: string;
  } | null;
}
type Form = {
  kind: "form"; thing: string; doc: string | null; title: string; editing: string;
  asks: { kind: "ask"; field: string }[];
  save: string; done: string | null; failed: string; unsaved: string | null;
}

type Thing = { kind: "thing"; name: string; doc: string | null; fields: Field[] };
type Field = {
  kind: "field"; name: string; doc: string | null; label: string; type: Type;
  optional: boolean;
  needed: boolean;    // a new thing cannot do without it: not optional, and no start
  starts: { kind: "start"; value: string | number | boolean; needed: false } | null;
  unit: string | null; icon: string | null; done: string | null; failed: string | null;
}
type Type =
  | { kind: "text"; atMost: number | null }
  | { kind: "number"; from: number | null; to: number | null }
  | { kind: "yesOrNo" | "date" | "picture" }
  | { kind: "choice" | "choices"; options: { kind: "option"; name: string; label: string }[] }
  | { kind: "lines"; atMost: number | null }
  | { kind: "picked"; list: string };
```

A program of several files gives one `Ui` per file. An implementor joins their
lists of screens, things and so on.

## Diagnostics

All are errors except `never-used`, a warning.

| Code | When | Reported at |
|---|---|---|
| `needs-loading`, `needs-failed` | A list or page does not say what it shows while it loads, or when it cannot. | its name |
| `needs-empty` | A list does not say what it shows when there is nothing. | its name |
| `needs-no-match` | A list with `search` or `filter` does not say what it shows when nothing matches. | its name |
| `needs-gone` | A page does not say what it shows when its thing is gone. | its thing |
| `needs-failed` | A form, a `deletes` or a field with a switch does not say what to tell people when it fails. | the thing, the action, the switch's field |
| `needs-confirm` | Something deletes without `confirm` or `without asking`, or has both. | the action, the question |
| `must-ask` | A form does not ask for a field that a new thing cannot do without. | the form |
| `needs-title`, `needs-icon`, `needs-thing`, `needs-save` | A list, `each` or form has no title; a screen no icon; a list no `holds`; a form no `save`. | its name or thing |
| `no-this` | `this note` on a screen, which is about no single thing. | the thing, or the action |
| `one-main` | A screen, page or row has a second main button. | `main` |
| `needs-layout`, `needs-look` | The app lacks a layout, a part of one, colours, `spacing` or `corners`. | the tabs, the layout, the colours |
| `field-type` | A field is used for what its type cannot do, such as a switch for a text. | the field |
| `colour` | A colour that is not `#RRGGBB`. | the colour |
| `unknown-icon` | An icon outside the set every platform draws. | the icon |
| `unresolved`, `wrong-kind` | A name that is not declared, or is something else, such as a page opened from a screen, or `adds a note` when a note has no form. | the name |
| `duplicate` | A name or a line that may be given once is given twice. | the later one |
| `never-used` | A screen without a tab or button, a list no screen shows, a page or form nothing opens. | its name |
| `syntax` | Anything else, such as a width, a colour in a view or a condition. | where it starts |

Not checked: that exactly one file has the `tabs`, that `where slot is dinner` names an option of `slot`, that a thing
has the field `opens the recipe` needs (rule 3), and that text is readable on its
surface.
