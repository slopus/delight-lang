import type { Args, Region } from './engine/world.ts';

/** `US-…` is a show, a basket or a customer in America, `EU-…` one in Europe. */
export const regionOf = (code: string): Region => (code.startsWith('US-') ? 'America' : 'Europe');

/** A basket's code is the code of its show, a slash and some more. */
const showOf = (args: Args): string => args['show'] ?? args['basket'].split('/')[0];

export const byShow = (args: Args) => ({ key: showOf(args), region: regionOf(showOf(args)) });
export const byBasket = (args: Args) => ({ key: args['basket'] as string, region: regionOf(args['basket']) });
export const byCustomer = (args: Args) => ({ key: args['customer'] as string, region: regionOf(args['customer']) });
export const allInEurope = () => ({ key: 'all', region: 'Europe' as const });
