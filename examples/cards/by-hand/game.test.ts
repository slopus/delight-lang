import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cards, frostbite, hiveTool } from './cards.ts';
import { bearCub, hornetQueen, miteCloud, paperWasp, robberBee, shrike } from './enemies.ts';
import { Chance } from './engine/chance.ts';
import { canUpgrade, type Copy, nameOf, textOf } from './engine/content.ts';
import { type Enemy, Fight, type Fighter, type Play, type Question } from './engine/fight.ts';
import { type Level, playOut, Run } from './engine/run.ts';
import { earlyFrost, hardWinter, mildAutumn, tansy, theLastHive, uncleBram } from './journey.ts';
import { keepsakes } from './keepsakes.ts';

const card = (name: string) => cards.find((c) => c.name === name)!;
const copy = (name: string): Copy => ({ card: card(name.replace('+', '')), upgraded: name.endsWith('+') });

/** A fight with only these cards, which are all in the first hand when there are at most five. */
function start(names: string[], enemies: Enemy[] = [robberBee], carried: string[] = [], level: Level = mildAutumn) {
  const player: Fighter = { name: 'Tester', health: 50, full: 60, guard: 0, statuses: new Map() };
  const own = keepsakes.filter((k) => carried.includes(k.name));
  const changes = [...(level.addsTo?.changes ?? []), ...level.changes];
  const hero = { player, coins: 0, deck: names.map(copy), keepsakes: own, level: { rules: [], changes } };
  const fight = new Fight(hero, enemies, new Chance(1), card);
  const asking = fight.run();
  let step = asking.next();
  const choose = (label: string) => {
    assert.ok(!step.done, 'the fight is over');
    const i = step.value.options.findIndex((o) => o.label === label || o.label.startsWith(`${label} on `));
    assert.notEqual(i, -1, `${label} is not in ${step.value.options.map((o) => o.label).join(', ')}`);
    step = asking.next(i);
  };
  const foe = fight.foes[0]!;
  return { fight, player, hero, foe, play: (...labels: string[]) => labels.forEach(choose), endTurn: () => choose('End your turn'), won: () => step.done && step.value };
}

/** Defends when something is about to hurt, and attacks otherwise. */
function simplePlayer({ ask, options }: Question, run: Run): number {
  if (ask === 'road') return Math.max(0, options.findIndex((o) => o.label === 'rest'));
  if (ask === 'choice') return run.player.health * 2 < run.player.full ? 0 : options.length > 1 ? 1 : 0;
  if (ask !== 'play') return 0;
  const { fight } = run;
  const value = ({ copy, target }: Play): number => {
    if (!copy) return 0;
    if (copy.card.type === 'habit') return 50;
    if (copy.card.type === 'burden') return 1;
    if (copy.card.type === 'skill') return fight!.attackPlanned && run.player.guard < 10 ? 40 : 5;
    return 30 - (target ? target.health / 100 : 0);
  };
  const values = options.map(value);
  return values.indexOf(Math.max(...values));
}

function transcript(run: Run): string[] {
  const lines: string[] = [];
  const won = playOut(run, (question, r) => {
    const i = simplePlayer(question, r);
    lines.push(`${r.player.health} ${r.coins} ${question.options[i]!.label}`);
    return i;
  });
  return [...lines, won ? 'won' : 'lost'];
}

test('the same seed is the same run, and another seed is another one', () => {
  for (let seed = 0; seed < 50; seed++) {
    assert.deepEqual(transcript(new Run(theLastHive, tansy, mildAutumn, seed)), transcript(new Run(theLastHive, tansy, mildAutumn, seed)));
  }
  assert.notDeepEqual(transcript(new Run(theLastHive, tansy, mildAutumn, 1)), transcript(new Run(theLastHive, tansy, mildAutumn, 2)));
});

test('a simple player sometimes wins, and wins less often on a harder level', () => {
  const wins = (level: Level) => {
    let n = 0;
    for (let seed = 0; seed < 600; seed++) if (playOut(new Run(theLastHive, seed % 2 ? tansy : uncleBram, level, seed), simplePlayer)) n++;
    return n;
  };
  const [mild, early, hard] = [mildAutumn, earlyFrost, hardWinter].map(wins);
  assert.ok(mild! > early! && early! > hard!, `${mild} ${early} ${hard}`);
  assert.ok(mild! < 600);
});

test('the words on a card are what it does', () => {
  assert.equal(textOf(copy('Hive Tool')), 'Deal 6 damage.');
  assert.equal(textOf(copy('Hive Tool+')), 'Deal 9 damage.');
  assert.equal(textOf(copy('Two Quick Jabs+')), 'Deal 4 damage 3 times.');
  assert.equal(textOf(copy('Behind the Smoke')), 'Deal 7 damage. If it has Haze, draw 2 cards.');
  assert.equal(textOf(copy('Stir It Up')), 'Apply 1 Sting for each Sting on it. Once.');
  assert.equal(textOf(copy('Stir It Up+')), 'Apply 1 Sting for each Sting on it.');
  assert.equal(textOf(copy('Second Wind+')), 'Draw 2 cards. Gain 1 more energy every turn.');
  for (const c of cards.filter((c) => c.rarity && c.rarity !== 'special')) assert.ok(canUpgrade({ card: c, upgraded: false }), c.name);
});

test('guard takes a hit first, and wears off after the enemies had their turn', () => {
  const { player, foe, play, endTurn } = start(['Wax Wall', 'Hive Tool']);
  play('Hive Tool', 'Wax Wall');
  assert.equal(foe.health, foe.full - 6);
  assert.equal(player.guard, 5);
  endTurn();
  assert.equal(player.health, 48);
  assert.equal(player.guard, 0);
});

test('Haze, Sticky and Fury: additions first, then percentages, rounded down once', () => {
  const { fight, player, foe, play } = start(['Hive Tool', 'Honey Splash']);
  play('Honey Splash');
  fight.change(player, 'Fury', 3);
  fight.change(player, 'Haze', 1);
  const before = foe.health;
  play('Hive Tool');
  assert.equal(before - foe.health, 10); // (6 + 3) x 0.75 x 1.5 = 10.125
});

test('Sting hurts at the start of a turn, past guard, and one wears off', () => {
  const { foe, play, endTurn } = start(['Poke the Nest', 'Stir It Up']);
  play('Poke the Nest', 'Stir It Up');
  assert.equal(foe.statuses.get('Sting'), 8);
  endTurn();
  assert.equal(foe.health, foe.full - 8);
  assert.equal(foe.statuses.get('Sting'), 7);
});

test('Bristles hurt whoever hits, once for each hit', () => {
  const { fight, player, foe, play } = start(['Two Quick Jabs']);
  fight.change(foe, 'Bristles', 2);
  play('Two Quick Jabs');
  assert.equal(player.health, 46);
});

test('Once leaves the fight, Fleeting only when held, and Frostbite stays', () => {
  const { fight, player, play, endTurn } = start(['Waggle Dance', 'Wet Wings', 'Frostbite'], [paperWasp]);
  play('Waggle Dance');
  endTurn();
  assert.equal(player.health, 48);
  assert.deepEqual(fight.hand.map(nameOf), ['Frostbite']);
});

test('Ready is in the first hand', () => {
  for (let seed = 0; seed < 20; seed++) {
    const deck = [...Array.from({ length: 12 }, () => ({ card: hiveTool, upgraded: false })), copy('Royal Jelly+')];
    const player: Fighter = { name: 'Tester', health: 50, full: 50, guard: 0, statuses: new Map() };
    const fight = new Fight({ player, coins: 0, deck, keepsakes: [], level: { rules: [], changes: [] } }, [paperWasp], new Chance(seed), card);
    fight.run().next();
    assert.equal(nameOf(fight.hand[0]!), 'Royal Jelly+');
  }
});

test('habits stay, and wait for their moment', () => {
  const { fight, player, play, endTurn } = start(['Busy Hands', 'Wax Wall', 'Flower Row'], [paperWasp]);
  play('Flower Row', 'Busy Hands', 'Wax Wall');
  assert.equal(player.guard, 7);
  assert.equal(player.statuses.get('Pollen'), undefined);
  endTurn();
  assert.equal(player.statuses.get('Pollen'), 1);
  assert.deepEqual(fight.habits.map(nameOf), ['Flower Row', 'Busy Hands']);
});

test('keepsakes bend the rules', () => {
  const whistle = start(['Stray Bee', 'Stray Bee', 'Stray Bee'], [shrike], ['Tin Whistle', 'Flask of Tea']);
  assert.equal(whistle.fight.energy, 4);
  whistle.play('Stray Bee', 'Stray Bee');
  assert.equal(whistle.player.guard, 0);
  whistle.play('Stray Bee');
  assert.equal(whistle.player.guard, 5);

  const glove = start(['Wax Wall'], [robberBee], ['Thistle Glove', 'Straw Hat']);
  assert.equal(glove.player.guard, 8);
  glove.endTurn();
  assert.equal(glove.foe.health, glove.foe.full - 2);
});

test('the last defeat still pays, and ends the fight at once', () => {
  const { fight, hero, foe, play, won } = start(['Spade'], [robberBee], ['Wooden Spoon']);
  fight.change(foe, 'health', 10 - foe.health);
  play('Spade');
  assert.equal(hero.coins, 12);
  assert.equal(hero.player.health, 55);
  assert.ok(won());
});

test('an enemy below half its health changes its plan at once, and only once', () => {
  const { fight, foe, endTurn } = start(['Frostbite'], [bearCub]);
  assert.equal(foe.plan, 'Sniff');
  fight.change(foe, 'health', Math.ceil(foe.full / 2) - foe.health);
  assert.equal(foe.plan, 'Sniff');
  fight.change(foe, 'health', -1);
  assert.equal(foe.plan, 'Bawl');
  endTurn();
  assert.equal(foe.statuses.get('Fury'), 3);
  assert.equal(foe.plan, 'Swipe');
  fight.change(foe, 'health', -1);
  assert.equal(foe.plan, 'Swipe');
});

test('called enemies wait a turn, and at most four stand there', () => {
  const { fight, player, foe, endTurn } = start(['Burr'], [hornetQueen, paperWasp, paperWasp]);
  endTurn();
  assert.deepEqual(fight.foes.map((f) => f.name), ['Hornet Queen', 'Paper Wasp', 'Paper Wasp', 'Drone']);
  assert.equal(player.health, 50);
  fight.change(foe, 'health', -80);
  endTurn();
  assert.equal(fight.foes.length, 4);
  assert.ok(fight.foes.every((f) => f.statuses.has('Fury')));
});

test('levels add up', () => {
  const run = new Run(theLastHive, tansy, hardWinter, 1);
  assert.deepEqual(run.deck.at(-1)!.card, frostbite);
  const { player, foe, endTurn } = start(['Wet Wings'], [robberBee], [], hardWinter);
  assert.ok(foe.full >= 22);
  endTurn();
  assert.equal(player.health, 42); // 7 x 1.15 = 8.05
});

test('rests, shops and the hand limit', () => {
  const run = new Run(theLastHive, tansy, earlyFrost, 1);
  run.keepsakes.push(keepsakes.find((k) => k.name === 'Market Basket')!);
  run.player.health = 10;
  let healed = 0;
  let slept = false;
  const prices: string[] = [];
  playOut(run, ({ ask, options }, r) => {
    if (r.fight) for (const foe of r.fight.alive) r.fight.change(foe, 'health', 1 - foe.health);
    if (slept) [healed, slept] = [r.player.health, false];
    if (options[0]!.label === 'Sleep by the fire' && !healed) {
      r.player.health = 10;
      slept = true;
      return 0;
    }
    if (ask === 'shop') prices.push(...options.map((o) => o.label));
    if (ask === 'road') return Math.max(0, options.findIndex((o) => o.label === 'shop'));
    return ask === 'play' || ask === 'choice' ? 0 : options.length - 1;
  });
  assert.equal(healed, 25); // 70 x 0.3 x 0.75 = 15.75
  assert.ok(prices.includes('Remove a card for 45'));

  const full = start(['Open the Hive+', 'Open the Hive+', 'Open the Hive+', 'Hive Tool', 'Hive Tool'], [miteCloud]);
  full.play('Open the Hive+', 'Open the Hive+', 'Open the Hive+');
  assert.equal(full.fight.hand.length, 10);
  assert.equal(full.fight.discardPile.length, 4);
});
