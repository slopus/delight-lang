// Every mistake is reported with its code where it was made. A case changes the
// small team below and marks what must be reported as «code|text»; `!` before a
// code makes it a warning. Nothing else may be reported.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const file = join(import.meta.dirname, 'test.delight');

const team = `use "./team"
team t {
  model Atlas {
    runs on "north/atlas"
    fits 200 thousand tokens
    costs 5 dollars per million tokens read
    costs 25 dollars per million tokens written
  }
  person Mia {
    reached in "mia"
    may approve any change
    if silent for 4 hours, refuse
  }
  automatic reviewer Gatekeeper {
    thinks with Atlas
    may review any change
    policy "Be careful."
    if unsure, ask Mia
  }
  question "Which one?" {
    goes to Mia
    if silent for 2 hours, "The first."
  }
  workplace Library { may write "/site" }
  mode Everyday { needs only what each tool needs }
  guard secrets {
    watches everything
    looks for text that starts with "key"
    hides what it finds
  }
  instructions "Rules" { says "Be kind." }
  memory the plan {
    lasts forever
    always in view
  }
  tool look {
    about "Look."
    changes nothing
    takes branch
  }
  tool release {
    about "Release it."
    changes the outside world
    needs approval by Mia
    needs review by Gatekeeper, unless branch is "test"
    takes branch
    if interrupted {
      look by branch
      if there is none, repeat
    }
  }
  agent Lead {
    goal "Release it."
    thinks with Atlas
    works inside Library
    may change files and the outside world
    directs Helper
    passes work down at most 1 level
    can release
    can ask "Which one?"
    follows "Rules"
    remembers the plan
    reports summary
    stops after 1 hour
  }
  agent Helper {
    goal "Help."
    thinks with Atlas
    works inside Library
    may change files
    can look
    reports summary
    stops after 5 dollars
  }
  start a request {
    when a person writes in "team"
    goes to Lead
    works in mode Everyday
    reports in "team"
  }
  scenario a release {
    given a request "Release it."
    must release
  }
}
`;

type Change = [from: string, to: string];

function check(...changes: Change[]): void {
  let marked = team;
  for (const [from, to] of changes) {
    assert.ok(marked.includes(from), from);
    marked = marked.replace(from, () => to);
  }
  const expected: string[] = [];
  let source = '';
  for (const part of marked.split(/(«[^|]+\|)/)) {
    const code = /^«(.+)\|$/.exec(part)?.[1];
    if (code === undefined) {
      source += part.replaceAll('»', '');
      continue;
    }
    const lines = source.split('\n');
    expected.push(`${lines.length}:${lines.at(-1)!.length + 1} ${code}`);
  }
  const actual = compile(source, { file }).diagnostics.map(
    (d) => `${d.range.start.line}:${d.range.start.column} ${d.severity === 'warning' ? '!' : ''}${d.code}`,
  );
  assert.deepEqual(actual.sort(), expected.sort(), source);
}

/** Adds `text` before the first agent. */
const add = (text: string): Change => ['  agent Lead {', `${text}\n  agent Lead {`];
/** Leaves a line out. */
const drop = (line: string): Change => [`    ${line}\n`, ''];

test('a team with no mistakes', () => check());

test('syntax', () => {
  check(['can release', '«syntax|is able to release»']);
  check(['for 4 hours,', 'for 4«syntax|,»']);
  check(['mode Everyday { needs', 'mode «syntax|everyday» { needs']);
  check(['question "Which one?"', 'question «syntax|"Which one."»']);
});

test('names that do not exist', () => {
  check(['can release', 'can release\n    can «unresolved|relaese»']);
  check(['can release', 'can release\n    can ask «unresolved|"Which two?"»']);
  check(['can release', 'can release\n    follows «unresolved|"Law"»']);
  check(['can release', 'can release\n    remembers «unresolved|the past»']);
  check(['can release', 'can release\n    directs «unresolved|Coder»']);
  check(['thinks with Atlas\n    works', 'thinks with «unresolved|Opus»\n    works']);
  check(['works inside Library', 'works inside «unresolved|Garden»']);
  check(['goes to Lead', 'goes to «unresolved|Boss»'], ['agent Lead', 'agent «!unused|Lead»']);
  check(['mode Everyday\n', 'mode «unresolved|Sunday»\n'], ['mode Everyday', 'mode «!unused|Everyday»']);
  check(['goes to Mia', 'goes to «unresolved|Omar»']);
  check(['approval by Mia', 'approval by «unresolved|Omar»']);
  check(['ask Mia', 'ask «unresolved|Omar»']);
  check(['written\n', 'written\n    if it fails, use «unresolved|Pilot»\n']);
  check(['says "Be kind."', 'says "Be kind." includes «unresolved|"Law"»']);
  check(['says "Be kind."', 'only when the work began with «unresolved|a storm»\n says "Run."']);
  check(['unless branch', 'unless «unresolved|channel»']);
  check(['look by branch', '«unresolved|peek» by branch']);
  check(['look by branch\n      if there is none, repeat', 'ask «unresolved|Omar» whether it happened\n if it did not, repeat\n if nobody answers, do not repeat']);
  check(['stops after 1 hour', 'pauses every 9 dollars until «unresolved|Omar» agrees\n    stops after 1 hour']);
  check(['reports in "team"', 'reports in "team"\n    one at a time for each «unresolved|route», others wait']);
  check(['must release', 'must «unresolved|relaese»']);
  check(['must release', 'must direct «unresolved|Coder»']);
  check(['must release', 'must ask «unresolved|"Why?"»']);
  check(['must release', 'must release\n    «unresolved|Omar» stays silent']);
  check(['must release', 'must release\n    the system restarts right after «unresolved|lunch»']);
  check(['must release', 'must release\n    «unresolved|Opus» checks that "it is good"']);
  check(['given a request "Release it."', 'given «unresolved|a storm»'], ['start a request', 'start «!untested|a request»']);
  check(add('  when a conversation gets long {\n    at 70 percent full, «unresolved|Opus» writes a summary\n    keep the last 9 messages\n  }'));
});

test('a reviewer is not a person, and a person is not a reviewer', () => {
  check(['approval by Mia', 'approval by «wrong-kind|Gatekeeper»']);
  check(['review by Gatekeeper', 'review by «wrong-kind|Mia»'], ['reviewer Gatekeeper', 'reviewer «!unused|Gatekeeper»']);
});

test('names that are taken, and lines that are given twice', () => {
  check(add('  model «duplicate|«!unused|Atlas»» {\n    runs on "x"\n    fits 9 thousand tokens\n    costs 1 dollar per million tokens read\n    costs 1 dollar per million tokens written\n  }'));
  check(['reviewer Gatekeeper {', 'reviewer «duplicate|«!unused|Mia»» {'], ['review by Gatekeeper', 'review by «wrong-kind|Mia»']);
  check(['takes branch\n    if', 'takes branch\n    takes «duplicate|branch»\n    if']);
  check(['directs Helper', 'directs Helper\n    directs «duplicate|Helper»']);
  check(['goal "Help."', 'goal "Help."\n    goal «duplicate|"Help more."»']);
  check(['must release', 'must release\n    Mia says no to everything\n    «duplicate|Mia» stays silent']);
  check(['stops after 5 dollars', 'stops after 5 dollars\n    «duplicate|stops after 6 dollars»']);
});

test('the blocks of a program are one team', () => {
  const read = (path: string) => {
    const [name, other] = path.endsWith('a.delight') ? ['a', 'b'] : ['b', 'a'];
    return `use "./team"
import "${other}.delight"
team ${name}
tool look { about "Look." changes nothing }
when a model fails { at most 3 tries 1 second apart }
question "Who?" { goes to Mia if silent for 1 hour, "Nobody." }
${name === 'a' ? 'person Mia { reached in "mia" may approve any change if silent for 1 hour, refuse }' : ''}
`;
  };
  const { diagnostics } = compile(read('a.delight'), { file: join(import.meta.dirname, 'a.delight'), read });
  assert.deepEqual(
    diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.file}:${d.range.start.line} ${d.code}`),
    ['a.delight:4 duplicate', 'a.delight:5 duplicate', 'a.delight:6 duplicate'],
  );
});

test('a block without a line it needs', () => {
  for (const [line, name] of [
    ['runs on "north/atlas"', 'Atlas'],
    ['fits 200 thousand tokens', 'Atlas'],
    ['costs 5 dollars per million tokens read', 'Atlas'],
    ['costs 25 dollars per million tokens written', 'Atlas'],
    ['reached in "mia"', 'Mia'],
    ['may approve any change', 'Mia'],
    ['if silent for 4 hours, refuse', 'Mia'],
    ['may review any change', 'Gatekeeper'],
    ['policy "Be careful."', 'Gatekeeper'],
    ['if unsure, ask Mia', 'Gatekeeper'],
    ['goes to Mia', '"Which one?"'],
    ['if silent for 2 hours, "The first."', '"Which one?"'],
    ['watches everything', 'secrets'],
    ['looks for text that starts with "key"', 'secrets'],
    ['hides what it finds', 'secrets'],
    ['lasts forever', 'the plan'],
    ['always in view', 'the plan'],
    ['about "Look."', 'look'],
    ['changes nothing', 'look'],
    ['goal "Help."', 'Helper'],
    ['may change files', 'Helper'],
    ['reports in "team"', 'a request'],
    ['works in mode Everyday', 'a request'],
    ['when a person writes in "team"', 'a request'],
    ['given a request "Release it."', 'a release'],
  ] as const) {
    const declared = /^"/.test(name) ? `question ${name}` : new RegExp(`\\w+ ${name} \\{`).exec(team)![0].slice(0, -2);
    const marked = declared.replace(name, `«incomplete|${name}»`);
    const also: Change[] = [];
    if (line.startsWith('works in mode')) also.push(['mode Everyday {', 'mode «!unused|Everyday» {']);
    if (line.startsWith('given')) also.push(['start a request', 'start «!untested|a request»']);
    if (line === 'changes nothing') also.push(['look by branch', '«find-changes|look» by branch']);
    check(drop(line), ...also, [declared, marked]);
  }
  check(['needs only what each tool needs', ''], ['mode Everyday {', 'mode «incomplete|Everyday» {']);
  check(['says "Be kind."', ''], ['"Rules" {', '«incomplete|"Rules"» {']);
  check(add('  «incomplete|when a conversation gets long { keep the last 9 messages }»'));
  check(add('  when a model fails «incomplete|{ at most 3 tries }»'.replace('when a model fails «incomplete|', '«incomplete|when a model fails ')));
  check(add('  «incomplete|when the system restarts { calls that change nothing run again }»'));
  check(['must release', ''], ['scenario a release', 'scenario «expects-nothing|a release»']);
});

test('more power than the agent has', () => {
  check(['can look', 'can «tool-too-strong|release»'], ['tool look', 'tool look']);
  check(['may change files\n', 'may change nothing\n'], ['can look', 'can «tool-too-strong|edit»'], add('  tool edit { about "Edit." changes files }'));
  check(['may change files and the outside world\n    directs', 'may change nothing\n    directs'], ['can release', 'can «tool-too-strong|release»'], ['directs Helper', 'directs «helper-too-strong|Helper»']);
  check(['may change files\n', 'may change files and the outside world\n'], ['may change files and the outside world\n    directs', 'may change files\n    directs'], ['can release', 'can «tool-too-strong|release»'], ['directs Helper', 'directs «helper-too-strong|Helper»']);
  check(['may write', 'may read'], ['works inside Library\n    may change files\n', 'works inside «nowhere-to-write|Library»\n    may change files\n']);
});

test('approvals', () => {
  check(drop('needs approval by Mia'), drop('needs review by Gatekeeper, unless branch is "test"'), ['tool release', 'tool «no-approval-rule|release»'], ['reviewer Gatekeeper', 'reviewer «!unused|Gatekeeper»']);
  check(['needs approval by Mia', 'needs no approval unless the mode asks\n    needs approval by Mia'], ['needs approval by Mia', '«approval-conflict|needs approval by Mia»']);
  check(['needs only what each tool needs', 'needs only what each tool needs\n    changing files also needs approval by Mia'], ['changing files', '«approval-conflict|changing files']);
  check(['may approve any change', 'may approve changes to files'], ['approval by Mia', 'approval by «cannot-approve|Mia»'], ['ask Mia', 'ask «cannot-approve|Mia»']);
  check(['may review any change', 'may review changes to files'], ['review by Gatekeeper', 'review by «cannot-approve|Gatekeeper»']);
  check(['needs only what each tool needs', 'changing the outside world also needs approval by «cannot-approve|Omar»'], add('  person Omar {\n    reached in "omar"\n    may approve changes to files\n    if silent for 1 hour, refuse\n  }'));
  check(['refuse', '«cannot-approve|Omar» decides'], add('  person Omar {\n    reached in "omar"\n    may approve changes to files\n    if silent for 1 hour, refuse\n  }'));
});

test('safety and recovery', () => {
  check(['    stops after 5 dollars\n', ''], ['agent Helper', 'agent «no-limit|Helper»']);
  check(['    if interrupted {\n      look by branch\n      if there is none, repeat\n    }\n', ''], ['tool release', 'tool «no-recovery|release»']);
  check(['changes nothing', 'changes nothing\n    «needless-recovery|if interrupted, repeat»']);
  check(['look by branch', '«find-changes|edit» by branch'], add('  tool edit { about "Edit." changes files takes branch }'));
  check(['if interrupted {\n      look by branch\n      if there is none, repeat\n    }', '«arguments|if interrupted {\n      find by branch\n      if there is none, repeat\n    }»'], add('  tool find { about "Find." changes nothing takes title }'));
  check(['looks for text that starts with "key"', 'Atlas checks whether "it is secret"'], ['hides what it finds', '«cannot-hide|hides what it finds»']);
  check(drop('passes work down at most 1 level'), ['goes to Lead', 'goes to «no-depth|Lead»']);
  check(['when a person writes in "team"', 'when a web call arrives at "/x"\n    task "Release it."'], ['start a request', 'start «unsigned|a request»'], ['a request "Release it."', 'a request']);
  check(['when a person writes in "team"', 'when it is "07:00" every day in "Pacific/Auckland"'], ['start a request', 'start «no-task|a request»'], ['a request "Release it."', 'a request']);
  check(['says "Be kind."', 'only after «percent|120» percent of a limit says "Stop."']);
  check(add('  when a conversation gets long {\n    at «percent|99» percent full, Atlas writes a summary\n    keep the last 9 messages\n  }'));
});

test('scenarios give what the work begins with', () => {
  check(['given a request "Release it."', 'given «wrong-given|a request»']);
  check(['when a person writes in "team"', 'when it is "07:00" every day in "Pacific/Auckland"\n    task "Release it."'], ['given a request', 'given «wrong-given|a request»']);
  check(['when a person writes in "team"', 'when it is "07:00" every day in "Pacific/Auckland"\n    task "Release it."'], ['given a request "Release it."', '«arguments|given a request { route "x" }»']);
});

test('nothing written in vain', () => {
  check(drop('directs Helper'), drop('passes work down at most 1 level'), ['agent Helper', 'agent «!unused|Helper»']);
  check(drop('can release'), ['tool release', 'tool «!unused|release»']);
  check(drop('can ask "Which one?"'), ['question "Which one?"', 'question «!unused|"Which one?"»']);
  check(drop('follows "Rules"'), ['instructions "Rules"', 'instructions «!unused|"Rules"»']);
  check(drop('remembers the plan'), ['memory the plan', 'memory «!unused|the plan»']);
  check(add('  workplace «!unused|Garden» { may read "/garden" }'));
  check(add('  mode «!unused|Sunday» { needs only what each tool needs }'));
  check(add('  person «!unused|Omar» {\n    reached in "omar"\n    may approve changes to files\n    if silent for 1 hour, refuse\n  }'));
  check(add('  model «!unused|Pilot» {\n    runs on "x"\n    fits 9 thousand tokens\n    costs 1 dollar per million tokens read\n    costs 1 dollar per million tokens written\n  }'));
});
