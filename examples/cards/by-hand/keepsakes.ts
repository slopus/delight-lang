import { keepsake } from './engine/content.ts';
import {
  apply, atEndOfFight, atStartOfFight, energyMore, everyThird, gain, heal, hitsDealMore, lose, offerMore, restsHeal, shopsCost,
  wheneverDefeated, wheneverYouAreHit,
} from './engine/rules.ts';

export const oldSmoker = keepsake('Old Smoker', 'starting', atStartOfFight(apply(1, 'Haze', { to: 'all enemies' })));
export const strawHat = keepsake('Straw Hat', 'starting', atStartOfFight(gain(8, 'guard')));
export const pressedFlower = keepsake('Pressed Flower', 'special', hitsDealMore(2, 'your'));

export const keepsakes = [
  oldSmoker,
  strawHat,
  keepsake('Tin Whistle', 'normal', everyThird('attack', gain(5, 'guard'))),
  keepsake('Dented Pail', 'normal', wheneverDefeated(gain(1, 'energy'))),
  keepsake('Thistle Glove', 'normal', wheneverYouAreHit(lose(2, 'health', { who: 'the attacker' }))),
  keepsake('Seed Pouch', 'normal', atStartOfFight(gain(3, 'Pollen'))),
  keepsake('Wooden Spoon', 'normal', atEndOfFight(heal(5))),
  keepsake('Flask of Tea', 'normal', energyMore(1), restsHeal(-50)),
  keepsake('Wool Socks', 'normal', restsHeal(40)),
  keepsake('Lucky Feather', 'normal', offerMore(1)),
  keepsake('Market Basket', 'normal', shopsCost(-25)),
  pressedFlower,
];
