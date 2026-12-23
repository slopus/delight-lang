import { allInEurope } from './codes.ts';
import { follow, HOUR, offer, type Service } from './engine/promises.ts';
import { orderPlaced } from './news.ts';

interface Visit {
  show: string;
  customer: string;
}

/** The shows that most people went to who also went to this one. */
export const suggestShows = offer<{ show: string }, { suggestedShows?: string[] }>(
  'suggest shows',
  { for: { services: ['Shows'] }, oldMs: HOUR, withinMs: 200, percent: 99 },
  (ctx, { show }) =>
    ctx.read((rows) => {
      const visits = [...rows.all<Visit>('visits')].map(([, v]) => v);
      const fans = new Set(visits.filter((v) => v.show === show).map((v) => v.customer));
      const counts = new Map<string, number>();
      for (const v of visits) {
        if (v.show !== show && fans.has(v.customer)) counts.set(v.show, (counts.get(v.show) ?? 0) + 1);
      }
      const best = [...counts].sort(([, a], [, b]) => b - a);
      return { suggestedShows: best.slice(0, 5).map(([other]) => other) };
    }),
);

export const suggestions: Service = {
  name: 'Suggestions',
  place: allInEurope,
  survives: 'a machine',
  offers: [suggestShows],
  follows: [
    follow(orderPlaced, (ctx, { order, show, customer }) =>
      ctx.change((tx) => tx.put('visits', order, { show, customer } satisfies Visit)),
    ),
  ],
};
