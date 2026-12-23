import type { StatusName } from '../words.ts';
import type { Enemy, Fight, Fighter } from './fight.ts';

/** A number, or two when an upgrade changes it. */
export type Amount = number | readonly [number, number];
export type Thing = 'health' | 'guard' | 'energy' | 'coins' | StatusName;
export type CardType = 'attack' | 'skill' | 'habit' | 'burden';

/** What an effect knows when it happens. */
export interface Context {
  fight: Fight;
  self: Fighter;
  target?: Fighter;
  attacker?: Fighter;
  upgraded: boolean;
}

export interface Effect {
  text(upgraded: boolean): string;
  run(context: Context): void;
  upgrades?: boolean;
  /** The player has to choose an enemy for it. */
  aimed?: boolean;
  attacks?: boolean;
}

export type When =
  | 'played' | 'held' | 'hit' | 'enemy defeated'
  | 'start of turn' | 'end of turn' | 'start of fight' | 'end of fight'
  | { play: CardType | 'card'; every: number };

export interface Rule extends Effect {
  when: When;
  upgradedOnly?: boolean;
}

export type Changing =
  | 'damage dealt' | 'damage taken' | 'damage by enemies' | 'health of enemies'
  | 'cards drawn' | 'energy gained' | 'guard kept'
  | 'cards offered' | 'healing at rests' | 'prices';

/** A rule of the game that is different while something is there. */
export interface Change {
  what: Changing;
  points?: Amount;
  percent?: number;
  text(upgraded: boolean): string;
  upgrades?: boolean;
}

/** What is on a card, a status or a keepsake. */
export interface Rules {
  rules: Rule[];
  changes: Change[];
}

export function rulesOf(lines: (Rule | Change | Effect)[]): Rules {
  const changes = lines.filter((line): line is Change => 'what' in line);
  const rest = lines.filter((line): line is Rule | Effect => !('what' in line));
  return { changes, rules: rest.map((line) => ('when' in line ? line : { ...line, when: 'played' as const })) };
}

export const at = (amount: Amount, upgraded: boolean) => (typeof amount === 'number' ? amount : amount[upgraded ? 1 : 0]);
const differs = (...amounts: Amount[]) => amounts.some((amount) => typeof amount !== 'number');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** `n` after every change: first what is added, then each percentage, rounded down once. */
export function changed(n: number, changes: { points?: number; percent?: number }[]): number {
  let top = changes.reduce((sum, change) => sum + (change.points ?? 0), n);
  let bottom = 1;
  for (const { percent } of changes) {
    if (percent === undefined) continue;
    top *= 100 + percent;
    bottom *= 100;
  }
  return Math.max(0, Math.floor(top / bottom));
}

// ---- Effects ----

/** For each guard you have, or for each Sting on the target. */
export interface Each {
  each?: Thing;
  on?: 'you' | 'it';
}

function multiplied(amount: number, { each, on }: Each, { fight, self, target }: Context): number {
  return each === undefined ? amount : amount * fight.count(on === 'it' ? target! : self, each);
}

function eachText({ each, on }: Each): string {
  return each === undefined ? '' : ` for each ${each}${on === 'you' ? ' you have' : on === 'it' ? ' on it' : ''}`;
}

type To = 'target' | 'all enemies' | 'a random enemy' | 'the attacker';
interface Aim extends Each {
  to?: To;
  times?: Amount;
}

function targets(to: To, { fight, self, target, attacker }: Context): Fighter[] {
  if (self !== fight.player) return [fight.player];
  if (to === 'all enemies') return fight.alive;
  if (to === 'a random enemy') return fight.alive.length ? [fight.chance.pick(fight.alive)] : [];
  return [(to === 'target' ? target : attacker)!];
}

function aimed(verb: string, amount: Amount, what: string, aim: Aim, act: (c: Context, target: Fighter, n: number) => void): Effect {
  const { to = 'target', times = 1 } = aim;
  return {
    text: (up) =>
      `${verb} ${at(amount, up)} ${what}${to === 'target' ? '' : ` to ${to}`}${at(times, up) === 1 ? '' : ` ${at(times, up)} times`}${eachText(aim)}`,
    upgrades: differs(amount, times),
    aimed: to === 'target' || aim.on === 'it',
    run(c) {
      const n = multiplied(at(amount, c.upgraded), aim, c);
      if (n === 0) return;
      for (let i = 0; i < at(times, c.upgraded); i++) {
        for (const target of targets(to, c)) if (c.self.health > 0 && target.health > 0) act(c, target, n);
      }
    },
  };
}

export const deal = (amount: Amount, aim: Aim = {}): Effect => ({
  ...aimed('deal', amount, 'damage', aim, ({ fight, self }, target, n) => fight.hit(self, target, n)),
  attacks: true,
});

export const apply = (amount: Amount, status: StatusName, aim: Aim = {}): Effect =>
  aimed('apply', amount, status, aim, ({ fight }, target, n) => fight.change(target, status, n));

type Who = 'self' | 'it' | 'the attacker' | 'everyone on its side';

function own(verb: string, sign: number, amount: Amount, thing: Thing, { who = 'self', ...each }: Each & { who?: Who }): Effect {
  return {
    text: (up) => `${who === 'self' ? verb : `${who} ${verb}s`} ${at(amount, up)} ${thing}${eachText(each)}`,
    upgrades: differs(amount),
    aimed: each.on === 'it',
    run(c) {
      const n = multiplied(at(amount, c.upgraded), each, c);
      const whose = who === 'the attacker' ? [c.attacker!] : who === 'everyone on its side' ? c.fight.alive : [c.self];
      for (const fighter of whose) if (fighter.health > 0) c.fight.change(fighter, thing, sign * n);
    },
  };
}

export const gain = (amount: Amount, thing: Thing, options: Each & { who?: Who } = {}) => own('gain', 1, amount, thing, options);
export const lose = (amount: Amount, thing: Thing, options: Each & { who?: Who } = {}) => own('lose', -1, amount, thing, options);
export const heal = (amount: Amount) => own('heal', 1, amount, 'health', {});

export const loseAll = (thing: Thing, who: 'self' | 'it' = 'self'): Effect => ({
  text: () => `${who === 'it' ? 'it loses' : 'lose'} all ${thing}`,
  aimed: who === 'it',
  run({ fight, self, target }) {
    const whose = who === 'it' ? target! : self;
    fight.change(whose, thing, -fight.count(whose, thing));
  },
});

export const loseBadStatuses: Effect = {
  text: () => 'lose every bad status',
  run: ({ fight, self }) => fight.cleanse(self),
};

export const wearsOff = (amount: number, status: StatusName): Effect => ({
  text: () => `${amount} ${status} wears off`,
  run: ({ fight, self }) => fight.change(self, status, -amount),
});

export const draw = (amount: Amount): Effect => ({
  text: (up) => `draw ${plural(at(amount, up), 'card')}`,
  upgrades: differs(amount),
  run: ({ fight, upgraded }) => fight.draw(at(amount, upgraded)),
});

type Pile = 'hand' | 'discard pile' | 'draw pile';

export const add = (amount: Amount, card: { name: string }, pile: Pile): Effect => ({
  text: (up) => `${pile === 'draw pile' ? 'shuffle' : 'add'} ${at(amount, up)} ${card.name} ${pile === 'draw pile' ? 'into' : 'to'} your ${pile}`,
  upgrades: differs(amount),
  run: ({ fight, upgraded }) => fight.add(at(amount, upgraded), card.name, pile),
});

export const call = (amount: number, enemy: Enemy): Effect => ({
  text: () => `call ${amount} ${enemy.name}`,
  run: ({ fight }) => fight.call(amount, enemy),
});

// ---- When they happen ----

function rule(when: When, opening: string, effects: Effect[], holds: (c: Context) => boolean = () => true, needsTarget = false): Rule {
  return {
    when,
    text: (up) => `${opening}, ${effects.map((effect) => effect.text(up)).join(', ')}`,
    upgrades: effects.some((effect) => effect.upgrades),
    aimed: needsTarget || effects.some((effect) => effect.aimed),
    attacks: effects.some((effect) => effect.attacks),
    run(c) {
      if (holds(c)) for (const effect of effects) if (c.fight.canGoOn(c.self)) effect.run(c);
    },
  };
}

export const atStartOfYourTurn = (...effects: Effect[]) => rule('start of turn', 'at the start of your turn', effects);
export const atStartOfItsTurn = (...effects: Effect[]) => rule('start of turn', 'at the start of its turn', effects);
export const atEndOfItsTurn = (...effects: Effect[]) => rule('end of turn', 'at the end of its turn', effects);
export const atStartOfFight = (...effects: Effect[]) => rule('start of fight', 'at the start of every fight', effects);
export const atEndOfFight = (...effects: Effect[]) => rule('end of fight', 'at the end of every fight', effects);
export const wheneverYouAreHit = (...effects: Effect[]) => rule('hit', 'whenever you are hit', effects);
export const wheneverItIsHit = (...effects: Effect[]) => rule('hit', 'whenever it is hit', effects);
export const wheneverDefeated = (...effects: Effect[]) => rule('enemy defeated', 'whenever an enemy is defeated', effects);
export const ifStillHeld = (...effects: Effect[]) => rule('held', 'if you still hold this at the end of your turn', effects);
export const wheneverYouPlay = (play: CardType, ...effects: Effect[]) =>
  rule({ play, every: 1 }, `whenever you play ${play === 'attack' ? 'an' : 'a'} ${play}`, effects);
export const everyThird = (play: CardType, ...effects: Effect[]) =>
  rule({ play, every: 3 }, `every 3rd ${play} you play in a turn`, effects);

export const ifItHas = (status: StatusName, ...effects: Effect[]) =>
  rule('played', `if it has ${status}`, effects, ({ fight, target }) => fight.count(target!, status) > 0, true);
export const ifDefeated = (...effects: Effect[]) =>
  rule('played', 'if this defeats it', effects, ({ target }) => target!.health === 0, true);
export const ifAttackPlanned = (...effects: Effect[]) =>
  rule('played', 'if any enemy plans to attack', effects, ({ fight }) => fight.attackPlanned);

export const whenUpgraded = (effect: Effect): Rule => ({ ...effect, when: 'played', upgradedOnly: true, upgrades: true });

// ---- Changes ----

const moreOrLess = (percent: number) => `${Math.abs(percent)} percent ${percent > 0 ? 'more' : 'less'}`;

export const hitsDealMore = (points: number, whose: 'your' | 'its', each?: StatusName): Change => ({
  what: 'damage dealt',
  points,
  text: () => `${whose} hits deal ${points} more damage${eachText({ each })}`,
});
export const hitsDeal = (percent: number): Change => ({ what: 'damage dealt', percent, text: () => `its hits deal ${moreOrLess(percent)} damage` });
export const hitsOnItDeal = (percent: number): Change => ({ what: 'damage taken', percent, text: () => `hits deal ${moreOrLess(percent)} damage to it` });
export const enemyHitsDeal = (percent: number): Change => ({ what: 'damage by enemies', percent, text: () => `enemy hits deal ${moreOrLess(percent)} damage` });
export const enemiesHave = (percent: number): Change => ({ what: 'health of enemies', percent, text: () => `enemies have ${moreOrLess(percent)} health` });
export const restsHeal = (percent: number): Change => ({ what: 'healing at rests', percent, text: () => `rests heal ${moreOrLess(percent)} health` });
export const shopsCost = (percent: number): Change => ({ what: 'prices', percent, text: () => `shops cost ${moreOrLess(percent)}` });
export const drawMore = (points: number): Change => ({ what: 'cards drawn', points, text: () => `draw ${points} more card${points === 1 ? '' : 's'} every turn` });
export const energyMore = (points: number): Change => ({ what: 'energy gained', points, text: () => `gain ${points} more energy every turn` });
export const offerMore = (points: number): Change => ({
  what: 'cards offered',
  points,
  text: () => `choose from ${points} more card${points === 1 ? '' : 's'} after every fight`,
});
export const keepGuard: Change = { what: 'guard kept', text: () => 'keep your guard every turn' };
