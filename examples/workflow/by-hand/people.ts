import { hours, minutes } from './engine/calendar.ts';
import type { Person, Service } from './engine/flow.ts';

export const customer: Person = { name: 'customer', address: (facts) => facts['email'] as string };
export const surveyor: Person = { name: 'surveyor', address: 'surveys@larchmoves.example' };
export const planner: Person = { name: 'planner', address: 'planning@larchmoves.example' };
export const crewLeader: Person = { name: 'crew leader', address: 'crews@larchmoves.example' };
export const manager: Person = { name: 'manager', address: 'manager@larchmoves.example' };
export const owner: Person = { name: 'owner', address: 'owner@larchmoves.example' };

export const planningBoard: Service = { name: 'planning board', tries: 5, apart: minutes(1) };
export const bank: Service = { name: 'bank', tries: 8, apart: minutes(10) };
export const council: Service = { name: 'council', tries: 5, apart: hours(1), ifUnsure: planner };

export const parties = [customer, surveyor, planner, crewLeader, manager, owner, planningBoard, bank, council];

/** Who may report what. */
export const reports: Record<string, string> = {
  'keys received': customer.name,
  'deposit paid': bank.name,
  'bill paid': bank.name,
};
