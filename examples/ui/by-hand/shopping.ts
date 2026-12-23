import type { App } from './app.ts';
import { type Element, h } from './kit/element.ts';
import { atMost, choices, type Errors, Form, formView, required } from './kit/form.ts';
import { groupBy, listView, message } from './kit/loadable.ts';
import { AISLES, type Draft, type Item } from './model.ts';

type ItemDraft = Draft<Omit<Item, 'bought'>>;

export function shoppingScreen(app: App): Element[] {
  return [
    h('button', { label: 'Add an item', icon: 'add', tone: 'accent', onPress: () => addItem(app) }),
    h('button', { label: 'Clear bought items', icon: 'check', tone: 'danger', onPress: () => clearBought(app) }),
    listView(
      { label: 'Shopping list' },
      app.data().shopping,
      {
        loading: 'Loading your list',
        failed: 'Your list did not load',
        retry: () => app.actions.retry('shopping'),
        empty: message(
          'Nothing to buy',
          'What you add shows up here.',
          h('button', { label: 'Add an item', onPress: () => addItem(app) }),
        ),
      },
      (items) => groupBy(items, (item) => AISLES[item.aisle], (item) => itemRow(app, item)),
    ),
  ];
}

function itemRow(app: App, item: Item): Element {
  return h(
    'row',
    { label: item.name },
    item.amount ? h('text', { tone: 'muted' }, item.amount) : null,
    app.toggle(
      `bought ${item.id}`,
      { label: `Bought: ${item.name}` },
      item.bought,
      (bought) => app.actions.tickItem(item, bought),
      'The item did not change',
    ),
  );
}

function clearBought(app: App): void {
  app.ask({
    title: 'Clear bought items?',
    detail: 'They leave the list for everyone at home.',
    confirm: 'Clear bought items',
    onConfirm: () => app.send(app.actions.clearBought(), { failed: 'The list did not change' }),
  });
}

function addItem(app: App): void {
  const form = new Form<ItemDraft>({ name: '', amount: '', aisle: 'other' }, checkItem, app.changed);
  const save = () =>
    app.submit(form, (draft) => app.actions.saveItem(draft), { failed: 'The item was not added' });
  app.openForm({
    form,
    view: () =>
      formView(
        form,
        'Add an item',
        { submit: 'Add to the list', save, close: () => app.closeForm() },
        h('textField', form.field('name', 'Item')),
        h('textField', form.field('amount', 'Amount')),
        h('choiceField', { ...form.field('aisle', 'Aisle'), options: choices(AISLES) }),
      ),
  });
}

function checkItem(draft: ItemDraft): Errors<ItemDraft> {
  return {
    name: required(draft.name, 'Item') ?? atMost(draft.name, 60, 'characters'),
    amount: atMost(draft.amount, 20, 'characters'),
  };
}
