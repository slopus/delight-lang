import { type Element, h } from './element.ts';

export type Loadable<T> = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; value: T };

export function message(title: string, detail?: string, action?: Element): Element {
  return h('message', { label: title }, detail ? h('text', { tone: 'muted' }, detail) : null, action ?? null);
}

/** Shows `data` once it is ready, and says what is going on until then. */
export function whenReady<T>(
  data: Loadable<T>,
  say: { loading: string; failed: string; retry: () => void },
  view: (value: T) => Element | (Element | null)[],
): Element | (Element | null)[] {
  switch (data.state) {
    case 'loading':
      return h('skeleton', { label: say.loading });
    case 'failed':
      return message(say.failed, undefined, h('button', { label: 'Try again', onPress: say.retry }));
    case 'ready':
      return view(data.value);
  }
}

/** A list that says what is going on, also when there is nothing in it. */
export function listView<T>(
  props: { label: string; layout?: string },
  data: Loadable<T[]>,
  say: { loading: string; failed: string; retry: () => void; empty: Element },
  view: (items: T[]) => Element[],
): Element {
  return h('list', props, whenReady(data, say, (items) => (items.length ? view(items) : say.empty)));
}

export function groupBy<T>(items: T[], key: (item: T) => string, row: (item: T) => Element): Element[] {
  return [...Map.groupBy(items, key)].map(([label, group]) => h('group', { label }, group.map(row)));
}
