import type { App } from './app.ts';
import { type Element, h } from './kit/element.ts';
import { between, choices, type Errors, Form, formView, required } from './kit/form.ts';
import { groupBy, listView, message } from './kit/loadable.ts';
import { type Draft, type Meal, type Recipe, SLOTS } from './model.ts';

type MealDraft = Omit<Draft<Meal>, 'recipe' | 'day'> & { recipe: Recipe | null; day: string | null };

const dayName = new Intl.DateTimeFormat('en', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export function planScreen(app: App): Element[] {
  return [
    h('button', { label: 'Plan a meal', icon: 'add', tone: 'accent', onPress: () => planMeal(app) }),
    listView(
      { label: 'This week' },
      app.data().week,
      {
        loading: 'Loading the week',
        failed: 'The plan did not load',
        retry: () => app.actions.retry('week'),
        empty: message('An open week', 'Pick a recipe and a day to begin.', planButton(app)),
      },
      (meals) => groupBy(meals, (meal) => dayName.format(new Date(meal.day)), (meal) => mealRow(app, meal)),
    ),
  ];
}

export function tonightList(app: App): Element {
  return listView(
    { label: 'Tonight' },
    app.data().tonight,
    {
      loading: 'Checking the plan',
      failed: "Tonight's plan did not load",
      retry: () => app.actions.retry('tonight'),
      empty: message('Nothing planned for tonight', undefined, planButton(app)),
    },
    (meals) => meals.map((meal) => mealRow(app, meal)),
  );
}

function planButton(app: App): Element {
  return h('button', { label: 'Plan a meal', onPress: () => planMeal(app) });
}

function mealRow(app: App, meal: Meal): Element {
  return h(
    'row',
    { label: meal.recipe.name, onPress: () => app.openRecipe(meal.recipe.id) },
    h('text', { tone: 'muted' }, `${SLOTS[meal.slot]} · serves ${meal.serves}`),
    h('button', {
      label: `Take off the plan: ${meal.recipe.name}`,
      icon: 'close',
      onPress: () => app.send(app.actions.unplanMeal(meal), { failed: 'The meal is still on the plan' }),
    }),
  );
}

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
