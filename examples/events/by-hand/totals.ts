import type { Cents, Cost, Id, Repayment, State } from './model.ts';

/** Equal parts. Those named first pay the cents that are left over. */
export function shares({ amount, sharedBy }: Pick<Cost, 'amount' | 'sharedBy'>): Map<Id, Cents> {
  const part = Math.floor(amount / sharedBy.length);
  const left = amount % sharedBy.length;
  return new Map(sharedBy.map((person, i) => [person, part + (i < left ? 1 : 0)]));
}

/** Above 0, the others owe them. Below 0, they owe the others. */
export function balances(state: State): Map<Id, Cents> {
  const totals = new Map(Object.keys(state.people).map((id) => [id, 0]));
  const add = (person: Id, amount: Cents) => totals.set(person, (totals.get(person) ?? 0) + amount);
  for (const cost of Object.values(state.costs)) {
    add(cost.paidBy, cost.amount);
    for (const [person, share] of shares(cost)) add(person, -share);
  }
  for (const { paidBy, paidTo, amount } of Object.values(state.repayments)) {
    add(paidBy, amount);
    add(paidTo, -amount);
  }
  return totals;
}

export const spent = (state: State): Cents => Object.values(state.costs).reduce((sum, cost) => sum + cost.amount, 0);

/** A few repayments that would bring every balance to 0: the largest debt goes to the largest credit. */
export function wayToSettle(balance: Map<Id, Cents>): Omit<Repayment, 'day'>[] {
  const open = new Map(balance);
  const repayments: Omit<Repayment, 'day'>[] = [];
  for (;;) {
    const sorted = [...open].sort(([, a], [, b]) => a - b);
    const [paidBy, debt] = sorted[0] ?? ['', 0];
    const [paidTo, credit] = sorted.at(-1) ?? ['', 0];
    if (debt === 0) return repayments;
    const amount = Math.min(-debt, credit);
    repayments.push({ amount, paidBy, paidTo });
    open.set(paidBy, debt + amount).set(paidTo, credit - amount);
  }
}
