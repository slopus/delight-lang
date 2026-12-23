import type { App } from './app.ts';
import { type Element, h } from './kit/element.ts';
import { atMost, between, choices, type Errors, Form, formView, required } from './kit/form.ts';
import { listView, message, whenReady } from './kit/loadable.ts';
import { type Draft, type Recipe, type Tag, TAGS } from './model.ts';
import { planMeal } from './plan.ts';
import { LAYOUT } from './theme.ts';

type RecipeDraft = Draft<Omit<Recipe, 'favourite'>>;

export function recipesScreen(app: App): Element[] {
  const newRecipe = () => editRecipe(app);
  return [
    h('button', { label: 'New recipe', icon: 'add', tone: 'accent', onPress: newRecipe }),
    listView(
      { label: 'All recipes', layout: LAYOUT[app.device].cards },
      app.data().recipes,
      {
        loading: 'Loading your recipes',
        failed: 'Your recipes did not load',
        retry: () => app.actions.retry('recipes'),
        empty: message(
          'No recipes yet',
          'Start with one you know by heart.',
          h('button', { label: 'New recipe', onPress: newRecipe }),
        ),
      },
      (recipes) => {
        const shown = recipes.filter((recipe) => matches(recipe, app.search, app.tag));
        return [
          ...narrowing(app),
          ...(shown.length
            ? shown.map((recipe) => recipeRow(app, recipe))
            : [message('No recipe matches', 'Try fewer words or another tag.')]),
        ];
      },
    ),
  ];
}

function matches(recipe: Recipe, search: string, tag: Tag | null): boolean {
  const words = search.trim().toLowerCase();
  const text = [recipe.name, ...recipe.ingredients].join('\n').toLowerCase();
  return text.includes(words) && (tag === null || recipe.tags.includes(tag));
}

function narrowing(app: App): Element[] {
  return [
    h('search', {
      label: 'Search',
      value: app.search,
      onChange: (search: string) => {
        app.search = search;
        app.changed();
      },
    }),
    h('filter', {
      label: 'Tags',
      value: app.tag,
      options: choices(TAGS),
      onChange: (tag: Tag | null) => {
        app.tag = tag;
        app.changed();
      },
    }),
  ];
}

export function favouritesList(app: App): Element {
  return listView(
    { label: 'Favourites', layout: LAYOUT[app.device].cards },
    app.data().favourites,
    {
      loading: 'Loading your favourites',
      failed: 'Your favourites did not load',
      retry: () => app.actions.retry('favourites'),
      empty: message('No favourites yet', 'Tap the heart on a recipe you love.'),
    },
    (recipes) => recipes.map((recipe) => recipeRow(app, recipe)),
  );
}

function recipeRow(app: App, recipe: Recipe): Element {
  return h(
    'row',
    { label: recipe.name, onPress: () => app.openRecipe(recipe.id) },
    photo(recipe),
    h('text', { tone: 'muted' }, `${recipe.minutes} min · serves ${recipe.serves}`),
    favouriteToggle(app, recipe, `Favourite: ${recipe.name}`),
  );
}

function photo(recipe: Recipe): Element | null {
  return recipe.photo ? h('image', { label: `Photo: ${recipe.name}`, value: recipe.photo }) : null;
}

function favouriteToggle(app: App, recipe: Recipe, label: string): Element {
  return app.toggle(
    `favourite ${recipe.id}`,
    { label, icon: 'heart' },
    recipe.favourite,
    (favourite) => app.actions.starRecipe(recipe, favourite),
    'Your favourites did not change',
  );
}

export function recipePage(app: App, id: string): Element {
  const back = h('button', { label: 'Back', icon: 'back', onPress: () => app.back() });
  const content = whenReady(
    app.data().recipe(id),
    {
      loading: 'Opening the recipe',
      failed: 'The recipe did not load',
      retry: () => app.actions.retry('recipe', id),
    },
    (recipe) => (recipe ? recipeDetails(app, recipe) : message('This recipe was deleted')),
  );
  return h('page', { layout: LAYOUT[app.device].page }, back, content);
}

function recipeDetails(app: App, recipe: Recipe): (Element | null)[] {
  return [
    h('title', {}, recipe.name),
    photo(recipe),
    h(
      'facts',
      {},
      h('fact', { label: 'Time' }, `${recipe.minutes} min`),
      h('fact', { label: 'Serves' }, `${recipe.serves}`),
      recipe.tags.length ? h('fact', { label: 'Tags' }, recipe.tags.map((tag) => TAGS[tag]).join(', ')) : null,
    ),
    h('button', { label: 'Plan this', icon: 'calendar', tone: 'accent', onPress: () => planMeal(app, recipe) }),
    favouriteToggle(app, recipe, 'Favourite'),
    h('button', { label: 'Edit', icon: 'edit', onPress: () => editRecipe(app, recipe) }),
    h('button', { label: 'Delete', icon: 'delete', tone: 'danger', onPress: () => deleteRecipe(app, recipe) }),
    h('bullets', { label: 'Ingredients' }, ...recipe.ingredients),
    h('steps', { label: 'Method' }, ...recipe.steps),
  ];
}

function deleteRecipe(app: App, recipe: Recipe): void {
  app.ask({
    title: 'Delete this recipe?',
    detail: 'Meals planned with it are removed too.',
    confirm: 'Delete',
    onConfirm: async () => {
      const deleted = await app.send(app.actions.deleteRecipe(recipe), {
        done: 'Recipe deleted',
        failed: 'The recipe was not deleted',
      });
      if (deleted) app.closeRecipe(recipe.id);
    },
  });
}

export function editRecipe(app: App, recipe?: Recipe): void {
  const blank: RecipeDraft = { name: '', photo: null, minutes: 30, serves: 4, tags: [], ingredients: [], steps: [] };
  const { favourite: _, ...existing } = recipe ?? { ...blank, favourite: false };
  const form = new Form<RecipeDraft>(existing, checkRecipe, app.changed);
  const save = () =>
    app.submit(form, (draft) => app.actions.saveRecipe(draft), {
      done: 'Recipe saved',
      failed: 'The recipe was not saved',
    });
  app.openForm({
    form,
    unsaved: 'Discard what you wrote?',
    view: () =>
      formView(
        form,
        recipe ? 'Edit recipe' : 'New recipe',
        { submit: 'Save recipe', save, close: () => app.closeForm() },
        h('textField', form.field('name', 'Name')),
        h('imageField', form.field('photo', 'Photo')),
        h('numberField', { ...form.field('minutes', 'Time'), unit: 'min' }),
        h('numberField', form.field('serves', 'Serves')),
        h('choicesField', { ...form.field('tags', 'Tags'), options: choices(TAGS) }),
        h('linesField', form.field('ingredients', 'Ingredients')),
        h('linesField', form.field('steps', 'Method')),
      ),
  });
}

function checkRecipe(draft: RecipeDraft): Errors<RecipeDraft> {
  return {
    name: required(draft.name, 'Name') ?? atMost(draft.name, 80, 'characters'),
    minutes: between(draft.minutes, 1, 600),
    serves: between(draft.serves, 1, 20),
    ingredients: required(draft.ingredients, 'Ingredients') ?? atMost(draft.ingredients, 60, 'lines'),
    steps: required(draft.steps, 'Method') ?? atMost(draft.steps, 40, 'lines'),
  };
}
