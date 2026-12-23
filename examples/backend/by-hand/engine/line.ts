import type { WaitingLine } from './promises.ts';
import type { Args, Database, Place, Rows } from './world.ts';

/** How many people are ahead of this one, counting them too; 0 when it is their turn. */
export async function placeInLine(database: Database, line: WaitingLine, args: Args, person: string): Promise<number> {
  const { value } = await database.change(placeOf(line, args), (rows) => {
    const now = Date.now();
    const state = rows.get<{ last: number; called: number }>('line', 'state') ?? { last: 0, called: 0 };
    for (const [who, until] of rows.all<number>('turns')) {
      if (until > now) break;
      endTurn(rows, who);
    }
    let number = rows.get<number>('numbers', person);
    if (number === undefined) {
      number = ++state.last;
      rows.put('numbers', person, number);
      rows.put('people', `${number}`, person);
    }
    let turns = rows.get<number>('line', 'turns') ?? 0;
    while (turns < line.turns && state.called < state.last) {
      const next = `${++state.called}`;
      rows.put('turns', rows.get<string>('people', next)!, now + line.turnMs);
      rows.delete('people', next);
      turns++;
    }
    rows.put('line', 'state', state);
    rows.put('line', 'turns', turns);
    return Math.max(0, number - state.called);
  });
  return value;
}

export async function leaveLine(database: Database, line: WaitingLine, args: Args, person: string): Promise<void> {
  await database.change(placeOf(line, args), (rows) => {
    if (rows.get('turns', person) !== undefined) endTurn(rows, person);
  });
}

function endTurn(rows: Rows, person: string): void {
  rows.delete('turns', person);
  rows.delete('numbers', person);
  rows.put('line', 'turns', rows.get<number>('line', 'turns')! - 1);
}

const placeOf = (line: WaitingLine, args: Args): Place => ({ service: 'line', ...line.key(args), survives: 'a region' });
