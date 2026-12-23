import type { Model } from './engine/types.ts';

export const pilot: Model = {
  runsOn: 'harbour/pilot-4',
  effort: 'high',
  fits: 128_000,
  dollarsPerMillion: { read: 4, written: 16 },
};

export const atlas: Model = {
  runsOn: 'north/atlas-large',
  effort: 'high',
  fits: 200_000,
  dollarsPerMillion: { read: 5, written: 25 },
  ifItFails: pilot,
};

export const scout: Model = {
  runsOn: 'north/scout-small',
  effort: 'low',
  fits: 200_000,
  dollarsPerMillion: { read: 1, written: 4 },
  ifItFails: pilot,
};
