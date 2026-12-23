# App UI

A small language (a DSL) for the UI of an app, and one real app written in it.
[Delight](../../README.md) checks the program and turns it into JSON. An
*implementor*, a program for iOS, Android or the web, reads that JSON and shows
the app.

**Supper** keeps a household's recipes, plans the week's meals and holds the
shopping list. It has four tabs, a recipe page, three forms, search and filters.
It runs on a phone and on a desktop.

| File | What it is |
|---|---|
| [supper.delight](supper.delight) | the whole app |
| [supper.json](supper.json) | what an implementor reads |
| [ui/](ui/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand) | the same app in TypeScript, with tests |
| [diagnostics.test.ts](diagnostics.test.ts) | every mistake the language catches |

## The DSL next to the code

A meal, and the form that plans one:

```delight
thing Meal named .recipe {
  recipe: one of recipes "Recipe"
  day: Date "Day"
  slot: Slot = dinner "Meal"
  serves: Number(1..20) = 4 "Serves"

  form planMeal "Plan a meal" {
    submit "Add to the plan" sends saveMeal
  }

  action saveMeal { done: "Added to the plan", failed: "The meal was not planned" }
}
```

The code it stands for, from [by-hand/plan.ts](by-hand/plan.ts), without the
type of a meal and the form helpers:

```ts
export function planMeal(app: App, recipe: Recipe | null = null): void {
  const form = new Form<MealDraft>({ recipe, day: null, slot: 'dinner', serves: 4 }, checkMeal, app.changed);
  const save = () =>
    app.submit(form, (draft) => app.actions.saveMeal({ ...draft, recipe: draft.recipe!, day: draft.day! }), {
      done: 'Added to the plan',
      failed: 'The meal was not planned',
    });
  app.openForm({
    form,
    view: () =>
      formView(
        form,
        'Plan a meal',
        { submit: 'Add to the plan', save, close: () => app.closeForm() },
        recipePicker(app, form),
        h('dateField', form.field('day', 'Day')),
        h('choiceField', { ...form.field('slot', 'Meal'), options: choices(SLOTS) }),
        h('numberField', form.field('serves', 'Serves')),
      ),
  });
}

function recipePicker(app: App, form: Form<MealDraft>): Element {
  const { recipes } = app.data();
  const options = recipes.state === 'ready' ? recipes.value.map((value) => ({ value, label: value.name })) : [];
  return h('pickerField', { ...form.field('recipe', 'Recipe'), options, disabled: recipes.state !== 'ready' });
}

function checkMeal(draft: MealDraft): Errors<MealDraft> {
  return {
    recipe: required(draft.recipe, 'Recipe'),
    day: required(draft.day, 'Day'),
    serves: between(draft.serves, 1, 20),
  };
}
```

Both open the form from a recipe with that recipe already picked. The DSL does
not say so, because its spec says it once for every form.

## How much simpler

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 139 | 673 |
| By hand, in TypeScript | 718 | 6322 |
| **By hand / Delight** | **5.2x** | **9.4x** |
| The DSL's definition, written once | 545 | 4345 |
<!-- /measure -->

Tokens are the fairer number. The DSL's lines are short, so lines show a
smaller difference.

- **Some of the code is generic.** [by-hand/kit](by-hand/kit) is 1,305 of the
  6,322 tokens (21%): the element tree, loading states and form
  handling, which a UI library would normally provide. Without it the
  hand-written app is still 7.5 times the size of the DSL.
- **The code runs, and the DSL does not.** The DSL needs an implementor. It is
  written once and then runs every app written in this language.
- **The gap is widest here because apps repeat themselves.** Five lists, four
  tabs and three forms follow the same rules. An app with one unusual screen
  would gain far less.

## Why it is simpler

The program names three things: a recipe, a meal and an item. For each it says
how one looks in a row, in a list, on a page and in a form.

What every app does the same way is in the language's
[spec](ui/README.md#what-a-program-can-count-on), not in the program. Examples
are trying again, flipping a switch before the server answers, keeping what was
typed when saving fails, and remembering each tab's page. The hand-written app
has to do each of these in code and test it.

What is left is mostly words that people read. No language makes those shorter.

## What the checks catch

Both find a misspelled field. A type checker accepts all of these:

- A list that says nothing while it loads, when it is empty or when it failed.
- A search that can find nothing, with no message for it.
- A page for a recipe that someone else just deleted.
- An action that fails in silence, or destroys something without asking.
- A button with only an icon, which a screen reader cannot name.
- Two primary buttons on one screen.
- A page or form that nothing opens.

A pixel size or a condition inside a view is a syntax error. There is no way to
write one.

## What an implementor still has to write

- **An interpreter or generator** that follows the eight rules of the spec. To
  prove that the AST is enough, we wrote a throwaway interpreter for it, of
  about 3,600 tokens on top of the same kit. It ran Supper from
  [supper.json](supper.json). We pressed the same buttons in it and in the
  hand-written app, on phone and desktop. All 291 element trees were
  identical, and so were the actions sent.
- **The drawing**: how a row, a sheet or a date field looks on each platform.
  The hand-written app stops at the same place, so it needs this too.
- **The data and the actions**: loading `recipes`, saving a meal. A state
  language such as [`delight/store`](../../dsl/store/README.md) can describe
  these.
- **Shared wording**: "Try again", "Name is needed", dates, translations.

The interpreter and the kit together come to about three quarters of the
hand-written app, and a production one would be larger. So one app roughly breaks
even. The language pays off with the second app or the second platform.

## Best practices

**1. Name the things, not the widgets.** The first question is not "which
components?" but "what is this app about?". A `thing` holds its row, list, page
and form, so a recipe looks the same on every tab. Today shows `favourites` and
Recipes shows `recipes`, and both use one `row`.

**2. Make people answer the questions they forget.** A missing `empty` is an
error, not a blank screen that a customer finds. Ask only when it applies:
`unmatched` is needed only for a list with `search` or `filter`.

```
needs-unmatched: `recipes` can be narrowed to nothing: add `unmatched`
```

**3. Put behaviour in the spec and intent in the program.** `toggle .bought
sends tickItem` says what the switch is for. That it flips at once, and flips
back on failure, is one rule for all of them.

**4. Say the exception, not the list.** A form asks for every field, and
`skips: .favourite` names the one it does not. A new field cannot be left out by
accident, and skipping one without a default is an error.

**5. Give each word one job, everywhere.** `minutes: Number(1..600) "Time" unit
"min"` gives the form its label, limits and unit, the page its fact, and the
screen reader its name. An accessible name that is also the visible one cannot be
forgotten.

**6. Leave out what a screen must not do.** A view reads data by name and sends
actions by name. There are no conditions and no assignments, so data can only
flow one way. Raw colours and sizes exist only in `theme`.

**7. State what holds for the whole app once.** Two lines, `phone` and `desktop`,
turn tabs into a sidebar and sheets into dialogs. No screen mentions a width.

**8. Nest what belongs together, and let scope do the checking.** An action
declared in `Recipe` can only be sent from a recipe. `.field` always means the
thing around it. Both are checked by looking up a name, without a type system.

### When not to use a DSL here

- **The screens have little in common**: a drawing canvas, a video editor, a
  game. The rules in a spec only help when many screens follow them.
- **The look is the product.** A marketing page that needs exact control of
  layout and motion will fight a language that has no words for them.
- **It is one small app on one platform.** Writing the implementor costs as much
  as writing the app. Use a UI library.
- **You start adding `if` and expressions.** That screen wants code. Let the
  implementor supply it by name, and keep the language small.
