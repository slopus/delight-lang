import { type Company, type CompanyOffer, SECOND } from './engine/promises.ts';

export const chargeCard: CompanyOffer<{ card: string; totalPrice: number; basket: string }, { charge: string }> = {
  name: 'charge a card',
  once: 'basket',
  withinMs: 5 * SECOND,
};

export const refundCard: CompanyOffer<{ basket: string }, {}> = {
  name: 'refund a card',
  once: 'basket',
  withinMs: 5 * SECOND,
};

export const sendEmail: CompanyOffer<{ order: string; name: string; email: string }, {}> = {
  name: 'send an email',
  once: 'order',
  staysInRegion: true,
  withinMs: 5 * SECOND,
};

export const companies: Company[] = [
  { name: 'Bank', secret: 'BANK_KEY', offers: [chargeCard, refundCard] },
  { name: 'Postbox', secret: 'POSTBOX_KEY', offers: [sendEmail] },
];
