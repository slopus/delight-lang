import { type Amount, at, type CardType, type Change, type Effect, type Rule, type Rules, rulesOf } from './rules.ts';

export type Rarity = 'starting' | 'common' | 'uncommon' | 'rare' | 'special';
export type Keyword = 'Once' | 'Fleeting' | 'Ready';
type Line = Rule | Change | Effect;

export interface Card extends Rules {
  name: string;
  type: CardType;
  rarity: Rarity | null;
  /** Null when it cannot be played. */
  cost: Amount | null;
  keywords: { keyword: Keyword; when: 'always' | 'upgraded' | 'not upgraded' }[];
}

export const card = (
  name: string,
  rarity: Rarity | null,
  type: CardType,
  cost: Amount | null,
  lines: Line[],
  keywords: (Keyword | [Keyword, 'upgraded' | 'not upgraded'])[] = [],
): Card => ({
  name,
  rarity,
  type,
  cost,
  ...rulesOf(lines),
  keywords: keywords.map((k) => (typeof k === 'string' ? { keyword: k, when: 'always' } : { keyword: k[0], when: k[1] })),
});

export interface Copy {
  card: Card;
  upgraded: boolean;
}

export const costOf = ({ card, upgraded }: Copy) => (card.cost === null ? null : at(card.cost, upgraded));
export const nameOf = ({ card, upgraded }: Copy) => `${card.name}${upgraded ? '+' : ''}`;
export const has = ({ card, upgraded }: Copy, keyword: Keyword) =>
  card.keywords.some((k) => k.keyword === keyword && (k.when === 'always' || (k.when === 'upgraded') === upgraded));
export const canUpgrade = ({ card, upgraded }: Copy) =>
  !upgraded &&
  (typeof card.cost === 'object' && card.cost !== null ||
    card.keywords.some((k) => k.when !== 'always') ||
    [...card.rules, ...card.changes].some((line) => line.upgrades));

const sentence = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}.`;

/** The words printed on a card, made from what it does. */
export function textOf(copy: Copy): string {
  const { card, upgraded } = copy;
  const lines = [...card.rules.filter((rule) => upgraded || !rule.upgradedOnly), ...card.changes].map((line) => line.text(upgraded));
  const keywords = card.keywords.map((k) => k.keyword).filter((k) => has(copy, k));
  return [...lines, ...keywords].map(sentence).join(' ');
}

export interface Keepsake extends Rules {
  name: string;
  rarity: 'starting' | 'normal' | 'special';
}

export const keepsake = (name: string, rarity: Keepsake['rarity'], ...lines: (Rule | Change)[]): Keepsake => ({ name, rarity, ...rulesOf(lines) });
