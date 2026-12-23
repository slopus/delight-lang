import { maps, modes } from '../harbour.ts';
import { feel, leaving } from '../tuning.ts';
import { bot } from './bot.ts';
import { type Command, Game, NOTHING, other, steps, type Team } from './game.ts';
import type { Match } from './gathering.ts';
import { type View, viewOf } from './sight.ts';

/** A command for one step. `saw` is the step in which the player saw the others. */
export type Asked = Omit<Command, 'back'> & { step: number; saw: number };

/** What a device sends: its last commands, so that a lost message does no harm. */
export interface Asking {
  commands: Asked[];
}

/** What the server sends in every step. `newest` is the last step it has a command for. */
export interface Telling {
  view: View;
  newest: number;
}

interface Player {
  heard: number;
  commands: Map<number, Asked>;
  newest: number;
  walk: Command['walk'];
}

/** Runs one match. Times are in seconds. */
export class Server {
  readonly game: Game;
  /** `null` for a bot. */
  readonly #players: (Player | null)[];
  readonly #emptySince: [number | null, number | null] = [null, null];

  constructor({ mode, teams }: Match, seed: number, now: number) {
    this.game = Game.start(modes.find((m) => m.name === mode)!, maps, seed, teams.map((team) => team.map((s) => s.hero)));
    this.#players = teams.flat().map(({ id }) => (id === null ? null : { heard: now, commands: new Map(), newest: 0, walk: null }));
  }

  hear(id: number, { commands }: Asking, now: number): void {
    const player = this.#players[id];
    if (!player) return;
    player.heard = now;
    for (const command of commands) {
      player.newest = Math.max(player.newest, command.step);
      if (command.step > this.game.state.step) player.commands.set(command.step, command);
    }
  }

  tick(now: number): void {
    const step = this.game.state.step + 1;
    this.game.step(this.#players.map((player, id) => (player ? this.#command(player, id, step, now) : bot(this.game, viewOf(this.game, id)))));
    for (const team of [0, 1] as const) this.#leave(team, now);
  }

  tell(id: number): Telling {
    return { view: viewOf(this.game, id), newest: this.#players[id]?.newest ?? 0 };
  }

  #command(player: Player, id: number, step: number, now: number): Command {
    const silent = now - player.heard;
    if (silent >= leaving.noticedAfter + leaving.botAfter) return bot(this.game, viewOf(this.game, id));
    if (silent >= leaving.noticedAfter) return NOTHING;
    const asked = player.commands.get(step);
    player.commands.delete(step);
    // A command that has not come in time: the hero walks on as before.
    if (!asked) return { ...NOTHING, walk: player.walk };
    player.walk = asked.walk;
    return { ...asked, back: Math.min(Math.max(0, step - asked.saw), steps(feel.lookBack)) };
  }

  /** A team that everyone has left loses. */
  #leave(team: Team, now: number): void {
    const { state } = this.game;
    const players = this.#players.filter((p, id) => p && state.heroes[id]!.team === team);
    const gone = players.length > 0 && players.every((p) => now - p!.heard >= leaving.noticedAfter);
    const since = gone ? (this.#emptySince[team] ?? now) : null;
    this.#emptySince[team] = since;
    if (since !== null && now - since >= leaving.teamGoneAfter) state.winner ??= other(team);
  }
}
