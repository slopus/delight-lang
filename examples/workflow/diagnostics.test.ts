// Every mistake is reported with its code where it was made. A case changes the
// small process below and marks what must be reported as «code|text»; `!` before
// a code makes it a warning. Nothing else may be reported.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const file = join(import.meta.dirname, 'test.delight');

const adoption = `use "./process"
process adoption {
  begins with a request from family {
    gives email
    gives visit day, a date
  }
  goes through { get to know each other }
  then, with no way back { hand over }
  if it ends early {
    when refused, tell family "We are sorry."
    then undo what was done, latest first
    if an undo fails or takes 2 days, the work goes to vet
  }
  times are in "Europe/Lisbon"

  stage get to know each other
    if not done 1 day before visit day, end as refused
    step look at the home {
      done by vet
      gives garden, yes or no
      gives size, in square metres
      gives pets, as a list
      to undo, forget the home
      after 2 days, remind vet
      after 1 more day, end as refused
    }
    step hold the dog {
      done by kennel
      to undo, release the dog
      if it fails, the work goes to vet
    }
    ask for approval of size {
      from vet
      if refused, back to look at the home
      after 1 day, turn to boss
      after 1 more day, end as refused
    }
    only if garden { tell family "Lucky dog." }
    wait until "09:00" on visit day

  stage hand over, with no way back
    ask family "Shall we?" {
      on yes, go on
      on no, first find another day, then go on
      after 1 day, go on without an answer
    }
    for each pet in pets {
      do greet
      one after another
    }
    wait for papers signed {
      after 3 days, the work goes to vet
    }
    every 1 day, until dog eats {
      tell vet "Please call."
      at most 3 times, then the work goes to vet
    }

  job find another day, with no way back
    tell family "Another day, then."

  job greet, with no way back
    for one pet
    tell family "Hello, {pet}."

  let family see { during hand over "Today!" }
  let family ask "How big?" {
    answer "{size}"
    if we do not know yet, answer "Wait."
  }
  let family change visit day {
    until 2 days before visit day
    do these again if already done, then undo the old ones { hold the dog }
    if a service cannot do one of them { undo the new ones and keep the old ones }
  }
  let family cancel {
    until 1 day before visit day
    end as refused
  }

  person family {
    reached at email
    answers on the web
    can report papers signed
    can report dog eats
  }
  person vet {
    reached at "vet@paws.example"
    answers in the office app
    may approve size
  }
  person boss {
    reached at "boss@paws.example"
    answers in the office app
    may approve size
  }
  service kennel {
    at most 3 tries
    1 minute apart
    safe to ask twice
  }

  change of 1 May 2027 {
    because "Homes were too small."
    added look at the home
    those already under way do it too, unless they are past it
  }
}
`;

type Change = [from: string, to: string];

/** ` / ` in a change begins a new line. */
function check(...changes: Change[]): void {
  let marked = adoption;
  for (const [from, to] of changes) {
    assert.ok(marked.includes(from), from);
    marked = marked.replace(from, () => to.replaceAll(' / ', '\n'));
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

/** Leaves a line out. */
const drop = (line: string): Change => [line, ''];
/** Adds something to do at the end of the first stage, where there is still a way back. */
const early = (text: string): Change => ['    wait until "09:00" on visit day\n', `    wait until "09:00" on visit day\n    ${text}\n`];
/** The same in the last stage. */
const late = (text: string): Change => ['  job find', `    ${text}\n  job find`];

test('a process with no mistakes', () => check());

test('syntax', () => {
  check(['done by vet', '«syntax|made by vet»']);
  check(['after 1 more day, end', 'after 1 more day «syntax|end»']);
  check(['takes 2 days', 'takes 2 «syntax|weeks»']);
});

test('nobody waits forever', () => {
  check(['      after 2 days, remind vet\n      after 1 more day, end as refused\n', ''], ['done by vet', 'done by «waits-forever|vet»']);
  check(['      after 1 more day, end as refused\n    }\n    step', '    }\n    step'], ['after 2 days, remind vet', '«waits-forever|after 2 days, remind vet»']);
  check(['      after 1 day, go on without an answer\n', ''], ['ask family "Shall', 'ask «waits-forever|family» "Shall']);
  check(['      after 1 day, turn to boss\n      after 1 more day, end as refused\n', ''], ['approval of size', 'approval of «waits-forever|size»'], ['person boss', 'person «!unused|boss»']);
  check(['      after 3 days, the work goes to vet\n', ''], ['wait for papers signed', 'wait for «waits-forever|papers signed»']);
  check(['      at most 3 times, then the work goes to vet\n', ''], ['until dog eats', 'until «waits-forever|dog eats»']);
  check(['      if it fails, the work goes to vet\n', ''], ['done by kennel', 'done by «no-failure|kennel»']);
  check(['if it fails, the work goes to vet', 'after 1 day, the work goes to vet'], ['done by kennel', 'done by «no-failure|kennel»']);
  check(['if it fails, the work goes to vet', 'if it fails, the work goes to «person-or-service|vet»\n      after 1 day, the work goes to vet']);
});

test('times that count from the line before say so', () => {
  check(['after 1 more day, end as refused', '«which-time|after 1 day, end as refused»']);
  check(['after 2 days, remind vet', '«which-time|after 2 more days, remind vet»']);
  check(['after 1 day, go on without', '«which-time|after 1 more day, go on without»']);
  check(['after 2 days, remind vet', 'after 2 days, remind vet\n      «which-time|after 3 days, remind vet»']);
});

test('whoever is asked can answer, and may', () => {
  check(['    answers on the web\n', ''],
    ['ask family "Shall', 'ask «cannot-answer|family» "Shall'], ['let family see', 'let «cannot-answer|family» see'], ['let family ask', 'let «cannot-answer|family» ask'],
    ['let family change', 'let «cannot-answer|family» change'], ['let family cancel', 'let «cannot-answer|family» cancel']);
  check(['    reached at "boss@paws.example"\n    answers in the office app', '    reached at "boss@paws.example"'], ['turn to boss', 'turn to «cannot-answer|boss»']);
  check(['    may approve size\n  }\n  person boss', '  }\n  person boss'], ['approval of size', 'approval of «may-not-approve|size»']);
  check(['    may approve size\n  }\n  service', '  }\n  service'], ['approval of size', 'approval of «may-not-approve|size»']);
  check(['wait for papers signed', 'wait for «nobody-reports|papers lost»'], ['report papers signed', 'report «!unused|papers signed»']);
  check(['until dog eats', 'until «nobody-reports|dog sleeps»'], ['report dog eats', 'report «!unused|dog eats»']);
});

test('while there is a way back, everything can be undone', () => {
  check(['      to undo, release the dog\n', ''], ['step hold the dog', 'step «no-undo|hold the dog»'], ['{ hold the dog }', '{ «cannot-redo|hold the dog» }']);
  check(early('wait for «no-undo|papers signed» { after 1 day, end as refused }'));
  check(early('wait for papers signed { nothing to undo / after 1 day, end as refused }'));
  check(late('step play { done by kennel / «never-undone|nothing to undo» / if it fails, the work goes to vet }'));
  check(['after 3 days, the work goes to vet', 'after 3 days, end as «no-way-back|refused»']);
  check(['if not done 1 day before visit day, end as refused', ''], ['stage hand over, with no way back', 'stage hand over, with no way back\n    if not done 1 day before visit day, end as «no-way-back|refused»']);
  check(early('for each pet in pets { do «no-way-back|greet» / one after another }'));
});

test('every branch leads somewhere', () => {
  check(['      on no, first find another day, then go on\n', ''], ['ask family "Shall', 'ask «leads-nowhere|family» "Shall'], ['job find another day', 'job «!unused|find another day»']);
  check(['      on yes, go on\n      on no, first find another day, then go on\n', ''], ['ask family "Shall', 'ask «leads-nowhere|family» "Shall'], ['job find another day', 'job «!unused|find another day»']);
  check(['      if refused, back to look at the home\n', ''], ['approval of size', 'approval of «leads-nowhere|size»']);
  check(['if refused, back to look at the home', 'if refused, «wrong-outcome|go on»']);
  check(['if refused, back to look at the home', 'if refused, end as «no-reason|tired»']);
  check(['if refused, back to look at the home', 'if refused, back to «early|walk the dog»'], early('step walk the dog { done by kennel / nothing to undo / if it fails, the work goes to vet }'));
  check(['on yes, go on', 'on yes, back to «skipped|look at the home»']);
  check(['    if a service cannot do one of them { undo the new ones and keep the old ones }\n', ''], ['{ hold the dog }', '{ «no-failure|hold the dog» }']);
  check(['    do these again if already done, then undo the old ones { hold the dog }\n', ''], ['if a service cannot do one of them { undo the new ones and keep the old ones }', '«leads-nowhere|if a service cannot do one of them { undo the new ones and keep the old ones }»']);
});

test('jobs do not do each other forever', () => {
  check(['tell family "Another day, then."', 'ask family "Really?" { on yes, go on / on no, first «circle|find another day», then go on / after 1 day, end this job }']);
});

test('silence has an outcome that makes sense', () => {
  check(['after 1 more day, end as refused\n    }\n    step', 'after 1 more day, «wrong-outcome|go on»\n    }\n    step']);
  check(['after 1 more day, end as refused\n    }\n    only', 'after 1 more day, «wrong-outcome|go on without an answer»\n    }\n    only']);
  check(['after 1 more day, end as refused\n    }\n    only', 'after 1 more day, count it as refused\n    }\n    only']);
  check(['go on without an answer', '«wrong-outcome|go on»']);
  check(['go on without an answer', '«wrong-outcome|end this job»']);
  check(['after 2 days, remind vet', '«wrong-outcome|after 2 days, turn to vet»']);
  check(late('ask family "Weight?" { gives weight, in kilograms / after 1 day, «answer-missing|go on without an answer» }'));
  check(late('ask family "Toys?" { gives toys, as a list after 1 day, go on without an answer }'));
});

test('nothing is used before it is known', () => {
  check(['step look at the home', 'tell family "{«early|size»}"\n    step look at the home']);
  check(['only if garden { tell', 'only if garden { ask vet "Fence?" { gives fence, in metres / after 1 day, end as refused } tell'], early('tell family "{«skipped|fence»}"'));
  check(['"Hello, {pet}."', '"Hello, {«skipped|toys»}."'], ['tell family "Another day, then."', 'ask family "Toys?" { gives toys, as a list after 1 day, end this job }']);
  check(['during hand over "Today!"', 'during hand over "{«maybe-unknown|size»}"']);
  check(['    if we do not know yet, answer "Wait."\n', ''], ['answer "{size}"', 'answer "{«maybe-unknown|size»}"']);
  check(['answer "Wait."', 'answer "{«maybe-unknown|size»}"']);
  check(['"We are sorry."', '"{«maybe-unknown|size»}"']);
  check(['"Lucky dog."', '"{«unresolved|luck»}"']);
});

test('facts are used as what they are', () => {
  check(['on visit day\n', 'on «not-a-date|size»\n']);
  check(['only if garden', 'only if «not-yes-or-no|size»']);
  check(['only if garden', 'only if «not-a-number|pets» is above 2 «unit|metres»']);
  check(['only if garden', 'only if size is above 2 «unit|metres»']);
  check(['only if garden', 'only if size is below 20 square metres']);
  check(['in pets', 'in «not-a-list|size»']);
  check(['approval of size', 'approval of «not-a-number|pets»'], ['may approve size', 'may approve pets'], ['may approve size', 'may approve pets']);
  check(['"09:00"', '«not-a-time|"9 am"»']);
});

test('changing things halfway', () => {
  check(['    until 2 days before visit day\n', ''], ['let family change', 'let «no-limit|family» change']);
  check(['    until 1 day before visit day\n', ''], ['let family cancel', 'let «no-limit|family» cancel']);
  check(['change visit day', 'change «not-theirs|size»']);
  check(['change visit day {', 'change «not-a-date|email» {\n to a day at least 3 days from now']);
});

test('restarts', () => {
  check(['    safe to ask twice\n', ''], ['service kennel', 'service «asks-twice|kennel»']);
  check(['safe to ask twice', 'not safe to ask twice'], ['service kennel', 'service «asks-twice|kennel»']);
  check(['safe to ask twice', 'not safe to ask twice\n    if unsure whether it worked, ask vet']);
  check(['safe to ask twice', 'safe to ask twice\n    if unsure whether it worked, ask «asks-twice|vet»']);
});

test('the process itself changes', () => {
  check(['    those already under way do it too, unless they are past it\n', ''], ['change of 1 May', 'change of «under-way|1 May»']);
  check(['added look at the home', 'dropped look at the garden'], ['those already under way do it too, unless they are past it', '«under-way|those already under way do it too, unless they are past it»']);
  check(['added look', 'renamed see the home\n    added look'], ['change of 1 May', 'change of «incomplete|1 May»']);
  check(['added look at the home', 'added «unresolved|look at the garden»']);
  check(['    because "Homes were too small."\n', ''], ['change of 1 May', 'change of «incomplete|1 May»']);
});

test('names that do not exist', () => {
  check(['{ get to know each other }', '{ «unresolved|meet» }'], ['stage get to know each other', 'stage «!unused|get to know each other»']);
  check(['{ get to know each other }', '{ get to know each other / «wrong-kind|hand over» }']);
  check(['do greet', 'do «unresolved|meet»'], ['job greet', 'job «!unused|greet»']);
  check(['for each pet in pets {\n      do greet\n      one after another\n    }', '«arguments|for each pet in pets {\n      do find another day\n      one after another\n    }»'], ['job greet', 'job «!unused|greet»']);
  check(['remind vet', 'remind «unresolved|doctor»']);
  check(['remind vet', 'remind «wrong-kind|kennel»']);
  check(['during hand over', 'during «unresolved|lunch»']);
});

test('names that are taken, and lines that are given twice', () => {
  check(['gives garden, yes or no', 'gives garden, yes or no\n      gives «duplicate|garden»']);
  check(['step hold the dog', 'step «duplicate|look at the home»'], ['{ hold the dog }', '{ «unresolved|hold the dog» }']);
  check(['done by kennel', 'done by kennel\n      done by «duplicate|vet»']);
});

test('a block without a line it needs', () => {
  check(['      done by kennel\n', ''], ['step hold the dog', 'step «incomplete|hold the dog»'], ['service kennel', 'service «!unused|kennel»']);
  check(['      from vet\n', ''], ['approval of size', 'approval of «incomplete|size»']);
  check(['      one after another\n', ''], ['each pet', 'each «incomplete|pet»']);
  check(['    reached at "boss@paws.example"\n', ''], ['person boss', 'person «incomplete|boss»']);
  check(['    1 minute apart\n', ''], ['service kennel', 'service «incomplete|kennel»']);
  check(['    at most 3 tries\n', '    at most «incomplete|0» tries\n']);
  check(['    end as refused\n  }\n\n  person', '  }\n\n  person'], ['let family cancel', 'let «incomplete|family» cancel']);
  check(['    answer "{size}"\n', ''], ['ask "How big?"', 'ask «incomplete|"How big?"»']);
  check(['    if an undo fails or takes 2 days, the work goes to vet\n', ''], ['if it ends early', '«incomplete|if it ends early»']);
});

test('nothing is written in vain', () => {
  check(['    when refused', '    when «!unused|tired», tell family "Good night."\n    when refused']);
  check(['  service kennel', '  person «!unused|cat» { reached at "cat@paws.example" }\n  service kennel']);
});
