import { hours } from './engine/time.ts';
import type { Person, Question, Reviewer } from './engine/types.ts';
import { scout } from './models.ts';

export const omar: Person = { name: 'Omar', reachedIn: 'on-call', ifSilent: { after: hours(8) } };

export const mia: Person = { name: 'Mia', reachedIn: 'mia', ifSilent: { after: hours(4), ask: omar } };

export const gatekeeper: Reviewer = {
  name: 'Gatekeeper',
  model: scout,
  policy: [
    'Allow changes to code that serve the task.',
    'Allow news about finished work.',
    'Refuse promises, prices and names of passengers.',
  ],
  ifUnsure: mia,
};

export const whichDesign: Question = {
  title: 'Which design should we take?',
  person: mia,
  takes: { designs: { list: 'text' } },
  ifSilent: { after: hours(2), answer: 'Take the one that is easier to undo.' },
};
