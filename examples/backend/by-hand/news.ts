import type { News } from './engine/promises.ts';

export const showAdded: News<{ show: string; seats: string[]; price: number }> = { name: 'show added' };

export const orderPlaced: News<{ order: string; show: string; seats: string[]; customer: string }> = {
  name: 'order placed',
  inOrderFor: 'show',
};

export const ticketsReady: News<{ order: string; customer: string }> = { name: 'tickets ready' };
