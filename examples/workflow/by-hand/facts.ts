import { Calendar } from './engine/calendar.ts';
import type { Flow } from './engine/flow.ts';

export const calendar = new Calendar('Europe/London');

/** What is known about a move. The first five come with the request, the others from its steps. */
export interface Move {
  name: string;
  email: string;
  oldAddress: string;
  newAddress: string;
  movingDay: string;
  volume?: number;
  permitNeeded?: boolean;
  price?: number;
  deposit?: number;
  crew?: string;
  truck?: string;
  permitNumber?: string;
  deliveryDay?: string;
  damagedItems?: string[];
  amountDue?: number;
}

export const factsOf = (flow: Flow): Move => flow.facts as unknown as Move;

export const pounds = (amount: number | undefined): string => `£${amount!.toLocaleString('en-GB')}`;

export const inWords = (day: string | undefined): string =>
  new Date(`${day}T00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
