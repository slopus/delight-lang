# `acme/ui`

What an app shows, and what a person can do with it. The spec names the things
an app is about and says how each is shown: as a row, in a list, on its own
page and in a form. How that looks and works on a platform is up to whoever
implements it from the AST.

Definition: [dsl.yaml](dsl.yaml), grammar: [ui.ohm](ui.ohm). A complete
program: [supper.delight](../supper.delight).

```delight
use "./ui"

ui notes {
  theme {
    accent: "#A63C12" dark "#FFB59A"
    danger: "#B3261E" dark "#F2B8B5"
    text: "#231A16" dark "#F1DFD8"
    muted: "#6B5A52" dark "#BFA9A0"
    surface: "#FFF8F5" dark "#1A110E"
    spacing: 8
    corner: 12
  }
  phone { tabs: bar, pages: push, forms: sheet, cards: column }
  desktop { tabs: sidebar, pages: beside, forms: dialog, cards: grid }

  screen Notes "Notes" icon book {
    primary "New note" icon add opens writeNote
    show notes
  }

  thing Note named .title {
    title: Text(..80) "Title"
    lines: [Text] "Lines"

    row { opens: note }
    list notes "All notes" {
      loading: "Loading your notes"
      empty: "No notes yet"
      failed: "Your notes did not load"
    }
    page note {
      bullets: .lines
      button "Edit" icon edit opens writeNote
      loading: "Opening the note"
      gone: "This note was deleted"
      failed: "The note did not load"
    }
    form writeNote "New note" editing "Edit note" { submit "Save" sends saveNote }
    action saveNote { failed: "The note was not saved" }
  }
}
```

## What a program can count on

These hold for every program, so none of them is written in one.

1. **Data comes in by name, actions go out by name.** A list reads the data of
   its own name, a list of its things. A page reads the data of its own name,
   one thing by its `id`. Data is loading, failed or ready. The UI changes
   nothing itself: it sends an action and shows the data it gets next.
2. **A failed view offers to try again**, which asks for its data once more.
3. **What opens gets the thing it needs from where it was opened**: the thing
   shown there, or else that thing's field that holds one. So `opens: recipe` on
   a meal's row opens the meal's recipe.
4. **A form edits or creates.** Opened from its own thing, it edits that one.
   Opened from anywhere else, it makes a new one: fields start at their
   default, and a field that holds the thing it was opened from is filled in.
5. **A form asks for every field**, in order, except those it `skips`. A field
   is needed unless it has a `?`. Mistakes show after the first try to submit.
   A form that could not be saved says so and keeps what was typed. A saved
   form closes.
6. **A toggle flips at once**, and flips back when its action fails.
7. **Where the person is stays put.** Each tab remembers its open page. A
   successful action that `destroys` a thing closes that thing's pages in
   every tab.
8. **Everything has a name that can be read out.** A toggle and a picture are
   named by their field's label, a button by its own. In a row the thing's name
   is added: "Bought: Flour".

## Declarations

A string right after a name is what people read. `.name` is a field of the
thing being shown. Options in braces are separated by newlines, spaces or commas.

| Declaration | Meaning |
|---|---|
| `theme { ... }` | The only raw values: the colours `accent`, `danger`, `text`, `muted` and `surface`, each `"#RRGGBB" dark "#RRGGBB"`, and the sizes `spacing` and `corner`. |
| `phone { ... }`, `desktop { ... }` | How the whole app adapts. `tabs`: `bar` or `sidebar`. `pages`: `push` over the screen or show `beside` it. `forms`: `sheet` or `dialog`. `cards`: `column` or `grid`. |
| `screen Name "Title" icon i { ... }` | A tab, in the order written. It `show`s lists and has buttons. |
| `choice Name { a "A", b "B" }` | A fixed set of values and what people read for each. |
| `thing Name named <words> { ... }` | One kind of thing, and what it is called wherever it is mentioned. Every thing also has an `id`. |
| `command name { ... }` | An action that is about no thing in particular. |

### In a thing

| Declaration | Meaning |
|---|---|
| `field: Type "Label" unit "min"` | A field. `?` after the type makes it optional; `= value` is what a new one starts with. |
| `row { ... }` | One among many: `detail: <words>`, `picture: .field`, `opens: name`, toggles and buttons. |
| `list name "Title" as cards { ... }` | Many together, `as` `rows` (the default) or `cards`. `search: .a .b` finds text in those fields, `filter: .a` picks one choice, `group: .a` puts equal ones under a heading. The title is shown when a screen has several lists, and always read out. |
| `page name { ... }` | One alone. `picture`, `facts` (label and value; an empty one is left out), `bullets` and `steps` (numbered) show fields; toggles and buttons act. They appear in the order written. |
| `form name "Title" editing "Title" { ... }` | Creates, or edits when `editing` gives a title for it; without one both have the same. `skips: .a .b`, `unsaved: "…"` asks before changes are thrown away, `submit "Label" sends action`. |
| `action name destroys { ... }` | A change to one thing. `failed: "…"` tells people it did not work, `done: "…"` that it did. One that `destroys` cannot be undone, and asks `confirm: "…" "detail"` first; the button that sent it is the answer. |

Types are `Text`, `Number`, `Bool`, `Date`, `Image`, a choice, `[a list]` of
Text or of a choice, and `one of <list>`, a thing picked from that list. A
range follows the type: `Text(..80)` is at most 80 characters, `Number(1..600)`
a value, `[Text](..60)` a number of items. A Bool that is not optional and has no
default starts as false.

The states of a list or page are messages: `"Title" "detail" button "Label"
opens form`, where all but the title may be left out. `loading` is one string,
read out while a placeholder is drawn.

`<words>` are fields and strings joined by spaces: `.minutes "· serves"
.serves` is "25 min · serves 4". A field shows as its choice's label, its number
and unit, or the name of the thing it holds. An empty one adds nothing.

`primary` is the one button that matters most. `sends` sends an action of this
thing, or a command. `opens` opens a page, form or screen.

Wording that is the same everywhere, such as "Try again", "Cancel", "Name is
needed", and how dates are written, belongs to the implementor.

## AST

Every key is always present; absent values are `null`.

```ts
type Ui = {
  kind: "ui";
  theme: Record<"accent" | "danger" | "text" | "muted" | "surface", { kind: "colour"; light: string; dark: string }>
    & { spacing: number; corner: number };
  phone: Layout; desktop: Layout;
  screens: Screen[]; choices: Choice[]; things: Thing[]; commands: Action[];
}
type Layout = {
  kind: "layout"; tabs: "bar" | "sidebar"; pages: "push" | "beside";
  forms: "sheet" | "dialog"; cards: "column" | "grid";
}
type Screen = {
  kind: "screen"; name: string; doc: string | null; title: string; icon: string;
  lists: string[]; buttons: Button[];
}
type Choice = {
  kind: "choice"; name: string; doc: string | null;
  options: { kind: "option"; name: string; label: string }[];
}
type Thing = {
  kind: "thing"; name: string; doc: string | null; named: Words;
  fields: Field[]; row: Row | null; lists: List[]; pages: Page[]; forms: Form[]; actions: Action[];
}
type Field = {
  kind: "field"; name: string; doc: string | null; label: string; type: Type;
  optional: boolean; default: string | number | boolean | null; unit: string | null;
}
type Type =
  | { kind: "one" | "many"; of: string; min: number | null; max: number | null }
  | { kind: "pick"; list: string };
type Row = {
  kind: "row"; detail: Words; picture: string | null; opens: string | null; controls: (Toggle | Button)[];
}
type List = {
  kind: "list"; name: string; doc: string | null; title: string; as: "rows" | "cards";
  search: string[]; filter: string | null; group: string | null;
  loading: string; empty: Message; unmatched: Message | null; failed: Message;
}
type Page = {
  kind: "page"; name: string; doc: string | null;
  body: (
    | { kind: "picture" | "bullets" | "steps"; field: string }
    | { kind: "facts"; fields: string[] }
    | Toggle | Button
  )[];
  loading: string; gone: Message; failed: Message;
}
type Form = {
  kind: "form"; name: string; doc: string | null; title: string; editing: string;
  skips: string[]; unsaved: string | null; submit: { kind: "submit"; label: string; sends: string };
}
type Action = {
  kind: "action" | "command"; name: string; doc: string | null; destroys: boolean;
  confirm: { title: string; detail: string | null } | null; done: string | null; failed: string;
}
type Message = {
  kind: "message"; title: string; detail: string | null;
  button: { kind: "offer"; label: string; icon: string | null; opens: string } | null;
}
type Toggle = { kind: "toggle"; field: string; icon: string | null; sends: string };
type Button = {
  kind: "button"; label: string; icon: string | null; emphasis: "primary" | "normal";
  opens: string | null; sends: string | null;      // one of the two
}
type Words = (string | { kind: "fieldRef"; name: string })[];
```

## Diagnostics

All are errors except `never-used`, a warning.

| Code | When | Reported at |
|---|---|---|
| `needs-loading`, `needs-failed` | A list or page does not say what it shows while its data loads, or when it cannot. | its name |
| `needs-empty` | A list does not say what it shows when there is nothing. | its name |
| `needs-unmatched` | A list with `search` or `filter` does not say what it shows when nothing matches. | its name |
| `needs-gone` | A page does not say what it shows when its thing no longer exists. | its name |
| `needs-failed` | An action or command does not say what to tell people when it fails. | its name |
| `needs-confirm` | An action or command that `destroys` does not ask first. | its name |
| `needs-label` | A button or a field has no label. | the button, the field's name |
| `needs-default` | A form skips a field that is needed and has no default. | the skipped field |
| `needs-row` | A thing has a list and no `row`. | its name |
| `needs-submit` | A form has no `submit`. | its name |
| `needs-layout` | `phone` or `desktop` is missing, or lacks an option. | the block's contents, the layout |
| `needs-theme` | The theme is missing, or lacks a colour or size. | the block's contents, the theme's |
| `one-primary` | A screen, page or row has a second primary button. | `primary` |
| `field-type` | A field is used for what its type cannot do, such as a toggle for a Text. | the field |
| `range` | A range on a type that has none. | the type |
| `default` | A default of the wrong type. | the default |
| `colour` | A colour that is not `#RRGGBB`. | the colour |
| `unknown-icon` | An icon outside the set every platform draws. | the icon |
| `unresolved`, `wrong-kind` | A name that is not declared here, or is something else: a page opened from a screen, which has no thing to show; an action of another thing. | the name |
| `duplicate`, `duplicate-key` | A name, part or option given twice. Lists, pages, forms and screens share their names. | the later one |
| `never-used` | A list nothing shows, a page or form nothing opens, an action nothing sends. | its name |
| `syntax` | Anything else, such as a pixel size, a colour in a view or a condition. | where it starts |

Not checked: that a default is one of its choice's options, that the place a
page is opened from has the thing it needs (rule 3), and that text is readable
on its surface.
