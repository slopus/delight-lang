# App UI

```delight
screen Shopping {
  icon basket

  main button "Add an item" adds an item

  list shopping {
    title "Shopping list"
    holds every item
    group by aisle

    loading "Loading your list"
    failed "Your list did not load"
    empty "Nothing to buy" {
      hint "What you add shows up here."
      button "Add an item" adds an item
    }
  }
}

each item {
  title name
  detail amount
  switch bought
}
```

This is most of one tab of **Supper**, an app for a household's recipes, dinners
and shopping list. It is written in a small language (a DSL) for app UI.
[Delight](../../README.md) checks it and turns it into JSON. An *implementor*, a
program for iOS, Android or the web, reads that JSON and shows the app.

| Read | |
|---|---|
| [app.delight](app.delight) | the tabs, phone and desktop, the colours |
| [shopping.delight](shopping.delight) | the shopping list, whole |
| [plan.delight](plan.delight) | the week, and what is for dinner tonight |
| [recipes.delight](recipes.delight), [recipe.delight](recipe.delight), [recipe-fields.delight](recipe-fields.delight) | all recipes; one recipe and its form; what a recipe is made of |
| [ui/](ui/README.md) | the language: its spec, grammar and checks |
| [by-hand/](by-hand) | the same app in TypeScript, with tests |
| [app.json](app.json) | what an implementor reads |

## Next to the code

Planning a meal:

```delight
form for a meal {
  title "Plan a meal"

  ask recipe
  ask day
  ask slot
  ask serves

  save "Add to the plan"
  done "Added to the plan"
  failed "The meal was not planned"
}
```

The same form in [by-hand/plan.ts](by-hand/plan.ts), without its helpers:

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

function checkMeal(draft: MealDraft): Errors<MealDraft> {
  return {
    recipe: required(draft.recipe, 'Recipe'),
    day: required(draft.day, 'Day'),
    serves: between(draft.serves, 1, 20),
  };
}
```

The limits, labels and starting values are not missing from the DSL. They are
said once, where a meal is described:

```delight
serves is a number {
  from 1 to 20
  starts with 4
}
```

## How much simpler

<!-- measure -->
| | Lines | Tokens |
|---|---:|---:|
| In Delight | 289 | 725 |
| By hand, in TypeScript | 718 | 6336 |
| **By hand / Delight** | **2.5x** | **8.7x** |
| The DSL's definition, written once | 914 | 8384 |
<!-- /measure -->

Lines show a small difference on purpose. The language puts one idea on a line,
because that is what makes it easy to read. Tokens count the words, whatever the
layout.

- **Some of the code is generic.** [by-hand/kit](by-hand/kit) is 1,305 of the
  6,336 tokens (21%): the element tree, loading states and form handling,
  which a UI library would normally provide. Without it the hand-written app is
  6.9 times the size of the DSL.
- **The code runs, and the DSL does not.** The DSL needs an implementor, which is
  written once and then runs every app in this language.
- **Apps repeat themselves.** Five lists and three forms follow the same rules.
  An app with one unusual screen would gain far less.

## Why it is simpler

What every app does the same way is in the language's
[spec](ui/README.md#what-a-program-can-count-on), not in the program: trying
again, flipping a switch before the server answers, keeping what was typed when
saving fails, remembering each tab's page. The hand-written app does each of
these in code, and tests it.

What is left is mostly words that people read. No language makes those shorter.

## What the checks catch

A type checker accepts all of these:

- a list that says nothing while it loads, when it is empty or when it failed
- a search that can find nothing, with no message for it
- a page for a recipe that someone else just deleted
- something that deletes without asking, unless it says `without asking`
- a form that never asks for something a recipe cannot do without
- two main buttons on one screen
- a page or form that nothing opens

A width or a condition inside a view is a syntax error. There is no way to write
one.

## What an implementor still has to write

- **An interpreter or generator** that follows the spec's nine rules. To prove
  that the JSON is enough, we wrote a throwaway interpreter of about 3,600
  tokens on top of the same kit. We pressed the same buttons in it and in the
  hand-written app, on phone and desktop. All 291 element trees were
  identical, and so was every action sent.
- **The drawing**: how a row, a sheet or a date field looks on each platform. The
  hand-written app stops at the same place, so it needs this too.
- **The data**: loading `recipes` and `tonight`, saving a meal. A state language
  such as [`delight/store`](../../dsl/store/README.md) can describe these.
- **Shared wording**: "Try again", "Name is needed", dates, translations.

The interpreter and the kit together are about three quarters of the hand-written
app, and a production one would be larger. So one app roughly breaks even. The
language pays off with the second app or the second platform.

## Best practices

**1. Write the program before the grammar.** These files were written first, as
plain text, until they were pleasant to read. The grammar was then built to
accept them. Four AI readers, each new to the language and given no spec, read
the drafts in turn and listed every line they had to guess at. `form EditRecipe`,
which also made new recipes, became `form for a recipe`.

**2. Name the things, not the widgets.** Ask what the app is about before asking
which components it has. `each recipe` is said once, so a recipe looks the same
on every tab.

**3. One idea per line, most important word first.** `loading`, `failed`, `empty`:
the left edge alone tells you what a list covers.

**4. Make people answer the questions they forget.** A missing `empty` is an
error here, not a blank screen that a customer finds. Ask only when it applies:
`no match` is needed only when a list can be searched or filtered.

**5. A choice that is easy to regret must be written down.** Deleting takes a
`confirm`, or the words `without asking`. Leaving out both is an error, so nobody
deletes without asking by accident.

**6. Put behaviour in the spec and intent in the program.** `switch bought` says
what it is for. That it flips at once, and flips back on failure, is one rule for
all switches.

**7. Say what is true of a thing where the thing is described.** `from 1 to 20`
stands with `serves`, so the form, its check and the page all follow it.

**8. Leave out what a screen must not do.** There are no conditions, assignments,
widths or raw colours in a view. Data can only flow one way, because there are no
words for the other.

### When not to use a DSL here

- **The screens have little in common**: a drawing canvas, a video editor, a game.
- **The look is the product.** A page that needs exact control of layout and
  motion will fight a language without words for them.
- **It is one small app on one platform.** Writing the implementor costs as much
  as writing the app. Use a UI library.
- **You start adding `if` and expressions.** That screen wants code. Let the
  implementor supply it by name, and keep the language small.
