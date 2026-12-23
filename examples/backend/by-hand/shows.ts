import { allInEurope } from './codes.ts';
import { HOUR, MINUTE, offer, SECOND, type Service } from './engine/promises.ts';
import type { Rows } from './engine/world.ts';
import { showAdded } from './news.ts';
import { listFreeSeats } from './seats.ts';
import { suggestShows } from './suggestions.ts';

interface Show {
  artist: string;
  city: string;
  startTime: number;
}

type Found = Show & { show: string };

const list = (rows: Rows): Found[] => [...rows.all<Show>('programme')].map(([show, about]) => ({ show, ...about }));

const findShows = offer<{ city: string }, { showsFound: Found[] }>(
  'find shows',
  { for: { everyone: true }, oldMs: MINUTE, withinMs: SECOND / 2, percent: 99.9 },
  async (ctx, { city }) => ({ showsFound: await ctx.read((rows) => list(rows).filter((s) => s.city === city)) }),
);

const openShowPage = offer<
  { show: string },
  Partial<Show> & { freeSeats: string[]; price: number; suggestedShows?: string[] }
>(
  'open show page',
  {
    for: { everyone: true },
    oldMs: 10 * SECOND,
    withinMs: SECOND,
    percent: 99.9,
    needs: {
      'list free seats': { lastUpToMs: 5 * MINUTE },
      'suggest shows': { oldMs: HOUR, leaveOut: true },
    },
  },
  async (ctx, { show }) => {
    const [about, seats, more] = await Promise.all([
      ctx.read((rows) => rows.get<Show>('programme', show)),
      ctx.ask(listFreeSeats, { show }),
      ctx.ask(suggestShows, { show }),
    ]);
    return { ...about, ...seats, ...more };
  },
);

const addShow = offer<Found & { seats: string[]; price: number }, {}>(
  'add a show',
  { for: { people: 'promoters' }, once: 'show', withinMs: 5 * SECOND, percent: 99 },
  (ctx, { show, seats, price, artist, city, startTime }) =>
    ctx.change((tx) => {
      tx.put('programme', show, { artist, city, startTime } satisfies Show);
      tx.announce(showAdded, show, { show, seats, price });
      return {};
    }),
);

/** Old apps still ask for this. New ones find shows by city. */
const listEveryShow = offer<{}, { showsFound: Found[] }>(
  'list every show',
  {
    for: { everyone: true },
    oldMs: HOUR,
    withinMs: SECOND,
    percent: 99,
    ends: { at: Date.UTC(2027, 2, 1), say: 'Update the app to find shows.' },
  },
  async (ctx) => ({ showsFound: await ctx.read(list) }),
);

export const shows: Service = {
  name: 'Shows',
  place: allInEurope,
  survives: 'a region',
  offers: [findShows, openShowPage, addShow, listEveryShow],
  follows: [],
};
