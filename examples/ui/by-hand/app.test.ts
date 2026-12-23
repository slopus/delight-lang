// The app works: it is driven as a person would, by what is on the screen.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { App } from './app.ts';
import type { Element } from './kit/element.ts';
import type { Loadable } from './kit/loadable.ts';
import type { Data, Item, Meal, Recipe } from './model.ts';
import { LAYOUT, theme } from './theme.ts';

const soup: Recipe = {
  id: 'r1', name: 'Lentil soup', photo: 'soup.jpg', minutes: 25, serves: 4, tags: ['quick', 'vegetarian'],
  ingredients: ['Red lentils', 'Cumin'], steps: ['Fry the cumin.', 'Simmer.'], favourite: false,
};
const pie: Recipe = { ...soup, id: 'r2', name: 'Apple pie', photo: null, tags: ['baking'], ingredients: ['Apples'], favourite: true };
const meal: Meal = { id: 'm1', recipe: soup, day: '2026-03-02', slot: 'dinner', serves: 4 };
const flour: Item = { id: 'i1', name: 'Flour', amount: '500 g', aisle: 'pantry', bought: false };

const ready = <T>(value: T): Loadable<T> => ({ state: 'ready', value });

function start(change: Partial<Data> = {}) {
  const sent: unknown[][] = [];
  const outcome = { fails: false };
  const data: Data = {
    recipes: ready([soup, pie]), favourites: ready([pie]), tonight: ready([meal]), week: ready([meal]),
    shopping: ready([flour]), recipe: (id) => ready([soup, pie].find((r) => r.id === id) ?? null), ...change,
  };
  const actions = new Proxy({} as App['actions'], {
    get: (_, name) => async (...args: unknown[]) => {
      sent.push([name, ...args]);
      if (outcome.fails) throw new Error('offline');
    },
  });
  const app = new App(() => data, actions, () => {});
  const all = (): Element[] => {
    const walk = (e: Element): Element[] => [e, ...e.children.flatMap((c) => (typeof c === 'string' ? [] : walk(c)))];
    return walk(app.view());
  };
  const find = (type: string, label?: string) => all().find((e) => e.type === type && (label === undefined || e.props.label === label));
  const get = (type: string, label?: string) => find(type, label) ?? assert.fail(`no ${type} ${label ?? ''}`);
  const press = async (type: string, label: string) => {
    get(type, label).props.onPress!();
    await new Promise((done) => setImmediate(done));
  };
  const type = (label: string, value: unknown) => all().find((e) => e.props.label === label && e.props.onChange)!.props.onChange!(value);
  return { app, data, sent, outcome, all, find, get, press, type };
}

test('every list says what it shows while loading, when it failed and when it is empty', async () => {
  for (const [tab, name, list, count] of [
    ['Today', 'tonight', 'Tonight', 'Nothing planned for tonight'],
    ['Today', 'favourites', 'Favourites', 'No favourites yet'],
    ['Recipes', 'recipes', 'All recipes', 'No recipes yet'],
    ['Plan', 'week', 'This week', 'An open week'],
    ['Shopping', 'shopping', 'Shopping list', 'Nothing to buy'],
  ] as const) {
    const ui = start({ [name]: { state: 'loading' } });
    await ui.press('tab', tab);
    assert.equal((ui.get('list', list).children[0] as Element).type, 'skeleton');
    ui.data[name] = { state: 'failed' };
    await ui.press('button', 'Try again');
    assert.deepEqual(ui.sent, [['retry', name]]);
    ui.data[name] = ready([]);
    assert.ok(ui.find('message', count));
  }
});

test('a tab keeps its place, and a phone shows one page at a time', async () => {
  const ui = start();
  await ui.press('tab', 'Recipes');
  await ui.press('row', 'Lentil soup');
  assert.equal(ui.find('screen'), undefined);
  assert.equal(ui.get('page').props.layout, 'push');
  assert.deepEqual(ui.get('steps').children, soup.steps);
  await ui.press('tab', 'Plan');
  assert.equal(ui.find('page'), undefined);
  await ui.press('tab', 'Recipes');
  assert.ok(ui.find('page'));
  await ui.press('tab', 'Today');
  await ui.press('row', 'Lentil soup');
  await ui.press('button', 'Back');
  assert.ok(ui.find('screen', 'Today'));
  await ui.press('tab', 'Recipes');
  assert.ok(ui.find('page'));
});

test('a desktop shows the page beside the list, a sidebar and dialogs', async () => {
  const ui = start();
  ui.app.device = 'desktop';
  await ui.press('tab', 'Recipes');
  await ui.press('row', 'Lentil soup');
  assert.ok(ui.find('screen') && ui.find('page'));
  assert.equal(ui.get('tabs').props.layout, 'sidebar');
  assert.equal(ui.get('list').props.layout, 'grid');
  await ui.press('button', 'Edit');
  assert.ok(ui.find(LAYOUT.desktop.form));
});

test('searching and filtering narrow the recipes, down to none', async () => {
  const ui = start();
  await ui.press('tab', 'Recipes');
  const rows = () => ui.all().filter((e) => e.type === 'row').map((e) => e.props.label);
  ui.type('Search', 'cumin');
  assert.deepEqual(rows(), ['Lentil soup']);
  ui.type('Tags', 'baking');
  assert.deepEqual(rows(), []);
  assert.ok(ui.find('message', 'No recipe matches'));
  ui.type('Search', '');
  assert.deepEqual(rows(), ['Apple pie']);
});

test('a form says what is wrong, keeps what was typed when saving fails, and closes when it is saved', async () => {
  const ui = start();
  await ui.press('tab', 'Recipes');
  await ui.press('button', 'New recipe');
  assert.equal(ui.get('textField').props.error, undefined);
  ui.type('Time', 0);
  await ui.press('button', 'Save recipe');
  assert.equal(ui.get('textField').props.error, 'Name is needed');
  assert.equal(ui.get('numberField', 'Time').props.error, 'Enter a number from 1 to 600');
  assert.equal(ui.get('linesField', 'Method').props.error, 'Method is needed');
  assert.deepEqual(ui.sent, []);

  const typed = { name: 'Toast', photo: null, minutes: 5, serves: 4, tags: [], ingredients: ['Bread'], steps: ['Toast it.'] };
  ui.type('Name', 'x'.repeat(81));
  assert.equal(ui.get('textField').props.error, 'Use at most 80 characters');
  ui.type('Name', typed.name);
  ui.type('Time', 5);
  ui.type('Ingredients', typed.ingredients);
  ui.type('Method', typed.steps);
  ui.outcome.fails = true;
  await ui.press('button', 'Save recipe');
  assert.ok(ui.all().some((e) => e.children.includes('The recipe was not saved')));
  assert.equal(ui.get('textField').props.value, 'Toast');
  ui.outcome.fails = false;
  await ui.press('button', 'Save recipe');
  assert.deepEqual(ui.sent.at(-1), ['saveRecipe', typed]);
  assert.equal(ui.find('form'), undefined);
  assert.deepEqual(ui.get('notice').children, ['Recipe saved']);
  await ui.get('notice').props.onPress!();
  assert.equal(ui.find('notice'), undefined);
});

test('closing a changed recipe asks first; a form opened from a recipe has it filled in', async () => {
  const ui = start();
  await ui.press('tab', 'Recipes');
  await ui.press('row', 'Lentil soup');
  await ui.press('button', 'Edit');
  assert.ok(ui.find('form', 'Edit recipe'));
  assert.equal(ui.get('textField').props.value, 'Lentil soup');
  ui.type('Name', 'Dal');
  await ui.press('button', 'Cancel');
  assert.ok(ui.find('alert', 'Discard what you wrote?') && ui.find('form'));
  await ui.press('button', 'Discard');
  assert.equal(ui.find('form'), undefined);

  await ui.press('button', 'Plan this');
  assert.equal(ui.get('pickerField').props.value, soup);
  await ui.press('button', 'Add to the plan');
  assert.equal(ui.get('dateField').props.error, 'Day is needed');
  ui.type('Day', '2026-03-03');
  await ui.press('button', 'Add to the plan');
  assert.deepEqual(ui.sent, [['saveMeal', { recipe: soup, day: '2026-03-03', slot: 'dinner', serves: 4 }]]);
});

test('a switch flips at once, and back when its action fails', async () => {
  const ui = start();
  await ui.press('tab', 'Shopping');
  ui.outcome.fails = true;
  const toggle = () => ui.get('toggle', 'Bought: Flour 500 g');
  toggle().props.onPress!();
  assert.equal(toggle().props.selected, true);
  await new Promise((done) => setImmediate(done));
  assert.equal(toggle().props.selected, false);
  assert.deepEqual(ui.get('notice').children, ['The item did not change']);
});

test('deleting asks first, and closes the page once it is done', async () => {
  const ui = start();
  await ui.press('tab', 'Recipes');
  await ui.press('row', 'Lentil soup');
  await ui.press('button', 'Delete');
  assert.deepEqual(ui.sent, []);
  const [, , confirm] = ui.get('alert', 'Delete this recipe?').children as Element[];
  confirm!.props.onPress!();
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(ui.sent, [['deleteRecipe', soup]]);
  assert.equal(ui.find('page'), undefined);
});

test('a recipe that is gone says so', async () => {
  const ui = start({ recipe: () => ready(null) });
  await ui.press('row', 'Lentil soup');
  assert.ok(ui.find('message', 'This recipe was deleted'));
});

test('everything that can be used has a name, and the plan and the list are grouped', async () => {
  const ui = start();
  for (const tab of ['Today', 'Recipes', 'Plan', 'Shopping']) {
    await ui.press('tab', tab);
    for (const e of ui.all()) if ((e.props.onPress || e.props.onChange || e.type === 'image') && e.type !== 'notice') assert.ok(e.props.label, e.type);
    if (tab === 'Plan') assert.equal(ui.get('group').props.label, 'Monday, March 2');
    if (tab === 'Shopping') assert.equal(ui.get('group').props.label, 'Pantry');
  }
  assert.deepEqual(Object.keys(theme.dark), Object.keys(theme.light));
});
