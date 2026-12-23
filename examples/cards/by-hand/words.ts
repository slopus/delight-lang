import type { Keyword } from './engine/content.ts';
import {
  atEndOfItsTurn, atStartOfItsTurn, hitsDeal, hitsDealMore, hitsOnItDeal, lose, type Rules, rulesOf, wearsOff, wheneverItIsHit,
} from './engine/rules.ts';

export type StatusName = 'Sting' | 'Haze' | 'Sticky' | 'Fury' | 'Bristles' | 'Pollen';

export const statuses: Record<StatusName, Rules & { good: boolean }> = {
  Sting: {
    good: false,
    ...rulesOf([atStartOfItsTurn(lose(1, 'health', { who: 'it', each: 'Sting' }), wearsOff(1, 'Sting'))]),
  },
  Haze: { good: false, ...rulesOf([hitsDeal(-25), atEndOfItsTurn(wearsOff(1, 'Haze'))]) },
  Sticky: { good: false, ...rulesOf([hitsOnItDeal(50), atEndOfItsTurn(wearsOff(1, 'Sticky'))]) },
  Fury: { good: true, ...rulesOf([hitsDealMore(1, 'its', 'Fury')]) },
  Bristles: { good: true, ...rulesOf([wheneverItIsHit(lose(1, 'health', { who: 'the attacker', each: 'Bristles' }))]) },
  Pollen: { good: true, ...rulesOf([]) },
};

export const keywords: Record<Keyword, string> = {
  Once: 'After you play this, it is gone until the next fight.',
  Fleeting: 'If you still hold this at the end of your turn, it is gone until the next fight.',
  Ready: 'This starts every fight on top of your draw pile.',
};
