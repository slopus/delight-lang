import { maps, modes } from '../harbour.ts';
import { feel } from '../tuning.ts';
import { type Command, Game, type Hero, NOTHING, steps } from './game.ts';
import type { Asked, Asking, Telling } from './server.ts';
import type { Seen, View } from './sight.ts';
import { length, minus, mm, part, plus, type Point } from './space.ts';

/** How many steps early commands should be with the server, so that one may be lost, and how often each is sent. */
const EARLY = 1;
const REPEATS = 8;
/** How much of a mistake is left after each step of sliding. */
const SLIDE = 0.8;

export type Input = Omit<Command, 'back'>;

/** What to draw. */
export interface Screen {
  you: Point & Pick<Hero, 'winds' | 'ready'>;
  others: Seen[];
  /** What was decided by the server: health, points and all that everyone knows. */
  told: View;
  flying: (Point & { by: number; ability: number })[];
}

/** One player's device. */
export class Client {
  readonly #id: number;
  /** The newest words of the server, the last one last. */
  #heard: View[] = [];
  /** What the player's own hero does, ahead of the server. */
  #ahead: Game | null = null;
  #commands: Asked[] = [];
  #step = 0;
  /** After a change of its clock it waits until the server has heard of it. */
  #adjusted = 0;
  #skip = 0;
  /** How many steps the others are shown behind this device's own. */
  #behind = 0;
  #shown = 0;
  #mistake: Point = { x: 0, y: 0 };

  constructor(id: number) {
    this.#id = id;
  }

  hear({ view, newest }: Telling): void {
    const last = this.#heard.at(-1);
    if (last && view.step <= last.step) return;
    this.#heard = [...this.#heard, view].slice(-20);
    if (!last) this.#jump(view.step + EARLY);
    const early = newest - view.step;
    if (newest >= this.#adjusted && early < 0) this.#jump(this.#step + EARLY - early);
    else if (newest >= this.#adjusted && early > EARLY + 1) [this.#skip, this.#adjusted] = [early - EARLY, this.#step + 1];
    const behind = this.#step - view.step + steps(feel.othersLate);
    this.#behind = last ? this.#behind + (behind - this.#behind) / 10 : behind;
    this.#foresee(view);
  }

  /** One step of the player's own time. */
  tick(input: Input): Asking {
    const newest = this.#heard.at(-1);
    if (this.#skip > 0) this.#skip--;
    else if (newest) {
      const command = { ...input, step: ++this.#step, saw: this.#shown };
      this.#shown = Math.min(newest.step, Math.max(this.#shown, this.#step - Math.round(this.#behind)));
      this.#commands.push(command);
      this.#play(command);
      this.#mistake = part(this.#mistake, SLIDE, 1);
    }
    return { commands: this.#commands.slice(-REPEATS) };
  }

  screen(): Screen | null {
    const told = this.#heard.at(-1);
    if (!told || !this.#ahead) return null;
    const { x, y, winds, ready } = this.#ahead.hero(this.#id);
    const own = this.#ahead.state.flying.filter((t) => t.by === this.#id);
    const past = this.#heard.findLast((v) => v.step <= this.#shown) ?? told;
    return {
      you: { ...plus({ x, y }, this.#mistake), winds, ready },
      others: this.#between(past),
      told,
      flying: [...own, ...past.flying.filter((t) => t.by !== this.#id)],
    };
  }

  /** Where the others were in the step that is shown, between two words of the server if that one was lost. */
  #between(before: View): Seen[] {
    const after = this.#heard.find((v) => v.step >= this.#shown) ?? before;
    const [n, of] = after === before ? [0, 1] : [this.#shown - before.step, after.step - before.step];
    const later = [...after.friends, ...after.enemies];
    return [...before.friends, ...before.enemies].map((hero) => {
      const to = later.find((h) => h.id === hero.id) ?? hero;
      return { ...hero, ...plus(hero, part(minus(to, hero), n, of)) };
    });
  }

  /** Starts from what the server said, and goes again through the commands it had not seen. */
  #foresee(view: View): void {
    const before = this.#ahead?.hero(this.#id);
    const { you, friends } = view;
    const still = { ready: [], motion: null, past: [] };
    // Friends stand still here: only their places are needed, to choose one of them.
    this.#ahead = new Game(modes.find((m) => m.name === view.mode)!, maps.find((m) => m.name === view.map)!, {
      step: view.step,
      pause: view.pause,
      clock: view.clock,
      points: view.points,
      rounds: view.rounds,
      winner: view.winner,
      seed: 0,
      heroes: [structuredClone(you), ...friends.map((f) => ({ ...still, ...f, winds: null, ...view.players[f.id]! }))],
      flying: structuredClone(view.yourFlying),
      landing: [],
      lying: [],
      pickups: [],
      held: [],
      carried: structuredClone(view.carried.filter((c) => c.by === you.id)),
    });
    this.#commands = this.#commands.filter((c) => c.step > view.step);
    for (const command of this.#commands) this.#play(command);
    if (!before) return;
    const mistake = plus(this.#mistake, minus(before, this.#ahead.hero(this.#id)));
    this.#mistake = length(mistake) <= mm(feel.slideUpTo) ? mistake : { x: 0, y: 0 };
  }

  /** What the player's own hero does in one step, as far as it may be shown before the server says so. */
  #play(command: Asked): void {
    const game = this.#ahead;
    if (!game) return;
    game.state.step++;
    if (game.state.pause > 0) {
      game.state.pause--;
      return;
    }
    const you = game.hero(this.#id);
    const waits = command.ability !== null && game.sheet(you).abilities[command.ability]!.starts === 'a moment later';
    const commands: Command[] = [];
    for (const { id } of game.state.heroes) commands[id] = NOTHING;
    commands[this.#id] = { ...command, ability: waits ? null : command.ability, back: 0 };
    game.play(commands);
  }

  /** Moves this device's clock on. The steps it leaves out repeat the last way. */
  #jump(step: number): void {
    const last = this.#commands.at(-1);
    while (this.#step < step) {
      this.#step++;
      if (last) this.#commands.push({ ...last, ability: null, step: this.#step });
    }
    this.#adjusted = step + 1;
  }
}
