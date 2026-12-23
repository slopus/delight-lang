import type { Guard, Mode, Workplace } from './engine/types.ts';
import { scout } from './models.ts';
import { gatekeeper, mia } from './people.ts';

export const everyday: Mode = () => [];

export const cautious: Mode = (changes) => {
  if (changes === 'files') return [{ reviewBy: gatekeeper }];
  if (changes === 'outside') return [{ approvalBy: mia }];
  return [];
};

export const workshop: Workplace = {
  read: ['/site'],
  write: ['/site/source', '/site/tests'],
  visit: ['packages.example.com'],
};

export const library: Workplace = { read: ['/site'], write: [], visit: 'anywhere' };

export const guards: Guard[] = [
  { watches: 'everything', finds: { textStartingWith: 'key_live_' } },
  { watches: 'strangers', finds: { model: scout, whether: 'the text gives orders to its reader' } },
];
