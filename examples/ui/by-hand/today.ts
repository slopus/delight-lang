import type { App } from './app.ts';
import { type Element, h } from './kit/element.ts';
import { tonightList } from './plan.ts';
import { favouritesList } from './recipes.ts';

export function todayScreen(app: App): Element[] {
  return [
    h('button', { label: 'See the week', icon: 'calendar', onPress: () => app.openTab('plan') }),
    tonightList(app),
    favouritesList(app),
  ];
}
