// Every mistake is reported with its code where it was made. A case marks each
// expected code and its column after `#>` on the line it is reported on;
// nothing else may be reported.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const file = join(import.meta.dirname, 'test.delight');

/** What the cases below stand on, in a file of its own. */
const WORDS = `
regions {
  Europe
}
people who sign in {
  customers
}
codes with a region {
  show
  basket, of a show
}
codes {
  seat
}
lists {
  seats, each a seat
}
text {
  city
}
yes or no {
  sold
}
personal {
  email
}
secret {
  card
}`;

const store = (more = '') => `owns the shows {
  one record for each show
  holds city, sold
  refers to seats, basket
  kept together for each show
  lives in the region of the show
  survives the loss of a region
${more}}`;

const looks = (lines = '') => `offers look {
  for everyone
  takes show
  gives city
  may be 1 minute old
  answers within 1 second, 99 percent of the time
${lines}}`;

const changes = (lines = '') => `offers change {
  for everyone
  takes show, basket
  safe to repeat
  answers within 1 second, 99 percent of the time
${lines}}`;

/** Compiles a service and what is said of it; `other` is a second file, and each sees the other. */
function check(body: string, other = ''): void {
  const expected: string[] = [];
  /** Takes the marks out of a file. */
  const read = (text: string, where: string) =>
    text
      .split('\n')
      .map((line, i) => {
        const [code, marks = ''] = line.split('#>');
        for (const mark of marks.split(/\s+/).filter(Boolean)) expected.push(`${where}${i + 1}:${mark}`);
        return code!.trimEnd();
      })
      .join('\n');
  const ranked = ['look', 'change', 'buy'].filter((name) => body.includes(`offers ${name} `));
  const overload = `when there is too much to do {\n  never stop {\n    ${ranked.join('\n    ')}\n  }\n  people turned away see "Busy"\n}`;
  const source = read(
    `use "./backend" import "words.delight" import "other.delight"\nbackend mine\n${body}\n${ranked.length ? overload : ''}`,
    '',
  );
  const files: Record<string, string> = {
    'words.delight': `use "./backend"\nbackend words\n${WORDS}\n`,
    'other.delight': read(`use "./backend" import "test.delight" import "words.delight"\nbackend other\n${other}\n`, 'other '),
  };
  const actual = compile(source, { file, read: (path) => files[path.split('/').at(-1)!] ?? source })
    // A case need not use every word.
    .diagnostics.filter((d) => !(d.file === 'words.delight' && d.code === 'unused'))
    .map((d) => {
      const { line, column } = d.range.start;
      return `${d.file === 'other.delight' ? 'other ' : ''}${line}:${column}:${d.severity === 'warning' ? 'warning-' : ''}${d.code}`;
    });
  assert.deepEqual(actual.sort(), expected.sort(), source);
}

test('a service with no mistakes', () => {
  check(`service Mine\n${store()}\n${looks()}\n${changes()}`);
});

test('syntax', () => {
  check('service Mine\noffers wait {\nmay be old #> 8:syntax\n}');
  check('service mine #> 9:syntax');
  check(`service Mine\n${looks('  without an answer, wait #> 3:syntax\n')}`);
});

test('data has one owner, who says four things about it', () => {
  check(`service Mine\n${store()}`, `service Other
owns the visits {
  one record for each seat
  all kept together
  lives in Europe
  survives the loss of a machine
}`.replace('holds sold', 'refers to show'));
  check(`service Mine
owns the visits { #> 10:needs-promise
  one record for each show
  holds city
  lives in Europe
}`);
  // Files are read in the order of their imports, so the later one is this.
  check(`service Mine
owns the shows { #> 10:two-owners
  one record for each show
  holds city #> 9:two-owners
  all kept together
  lives in Europe
  survives the loss of a machine
}`, `service Other\n${store()}`);
});

test('personal data stays in its region, and a secret is kept nowhere', () => {
  const mine = (lines: string) => `service Mine
owns the people {
  one record for each show
  kept together for each show
${lines}
}`;
  check(mine(`  holds email
  lives in the region of the show
  never leaves the region
  survives the loss of a data centre`));
  check(mine(`  holds email #> 9:leaves-region
  lives in the region of the show
  survives the loss of a region`));
  check(mine(`  holds city
  lives in Europe #> 3:leaves-region
  never leaves the region
  survives the loss of a region #> 24:leaves-region`));
  check(mine(`  holds card #> 9:keeps-secret
  refers to email #> 13:copied
  lives in the region of the seat #> 30:no-region
  survives the loss of a region`));
  check(`service Mine\n${changes().replace('basket', 'email').replace('email', 'email #> 15:leaves-region')}`);
  check(`service Mine\n${looks().replace('gives city', 'gives email #> 9:leaves-region')}`);
  check(`service Mine\n${looks().replace('gives city', 'gives card #> 9:tells-secret')}`);
  check(`service Mine
${changes('  announces moved\n')}
news moved {
  tells email, card #> 9:leaves-region 16:tells-secret
  may get lost
}`, 'service Other\nfollows moved {\n  to see\n}');
});

test('what a customer may never see holds where data is kept together', () => {
  check(`service Mine\n${store('  never more than 1 show for a seat in one show\n')}`);
  check(`service Mine\n${store('  never more than 1 show for a seat #> 3:needs-in-one\n')}`);
  check(`service Mine\n${store('  never more than 1 show for a seat in one basket #> 44:wrong-kind\n')}`);
});

test('an offer says for whom, how fast, and whether it can be repeated', () => {
  check(`service Mine
offers look { #> 8:needs-callers 8:needs-goal 8:needs-repeat
  takes show
}`);
  check(`service Mine\n${looks('  safe to repeat\n').replace('offers look {', 'offers look { #> 8:looks-or-changes')}`);
  check(`service Mine\n${looks('  may be 1 hour old #> 10:duplicate\n')}`);
  check(`service Mine\n${changes().replace('safe to repeat', 'succeeds once for each seat #> 26:wrong-kind')}`);
  check(`service Mine\n${changes().replace('everyone', 'customers, only their own seat #> 33:wrong-kind')}`);
  check(`service Mine\n${changes().replace('everyone', 'guests #> 7:unresolved')}`);
  check(`service Mine\n${changes().replace('show, basket', 'show, thing #> 15:unresolved')}`);
  check(`service Mine\n${changes('  at most 5 times a minute for each person #> 37:unresolved\n')}`);
});

test('something that ends by itself, and something that is undone', () => {
  const twice = `${changes()}\n${changes('  after 5 minutes, change, unless sold\n').replace('offers change', 'offers buy')}`;
  check(`service Mine\n${twice}`);
  check(`service Mine\n${twice.replace('unless sold', 'unless city #> 35:not-yes-or-no')}`);
  check(`service Mine\n${twice.replace('5 minutes, change, unless sold', '5 minutes, look #> 20:unresolved')}`);
  check(`service Mine\n${changes('  undone by buy #> 13:undo-repeats\n')}\n${changes().replace('offers change', 'offers buy').replace('safe to repeat', 'succeeds once for each show')}`);
});

const needs = (lines: string, more = '') => `service Mine\n${looks(`  needs Other to help {\n${lines}\n  }\n${more}`)}`;
const help = (lines = '') => `service Other
offers help {
  for Mine
  takes show
  gives city
  may be 1 minute old
  answers within 1 second, 99 percent of the time
${lines}}`;

test('every need has a plan, and what it needs exists', () => {
  check(needs('    without an answer, leave it out'), help());
  check(needs('    without an answer, use the last one, up to 1 hour old'), help());
  check(needs('').replace('help {', 'help { #> 18:needs-plan'), help());
  check(needs('    without an answer, leave it out').replace('help {', 'heal { #> 18:not-offered'), help().replace('help {', 'help { #> 8:warning-unused'));
  check(needs('    without an answer, leave it out').replace('Other to help {', 'Nobody to help { #> 9:unresolved'), help().replace('help {', 'help { #> 8:warning-unused'));
  check(needs('    without an answer, leave it out').replace('help {', 'help { #> 18:not-allowed'), help().replace('for Mine', 'for Other'));
  check(needs('    without an answer, leave it out').replace('help {', 'help { #> 18:warning-ends-soon'), help('  ends on 1 May 2030 "Gone"\n'));
  // Someone waits for an answer, or nobody does.
  check(needs('    without an answer, keep trying for 1 day, then call the team #> 5:waits-too-long'), help());
  check(needs('    without an answer, leave it out #> 5:nobody-waits').replace('needs', 'afterwards needs'), help());
  check(`service Mine
follows moved {
  to see
  needs Other to help {
    without an answer, refuse "No" #> 5:nobody-waits
  }
}`, `${help('  announces moved\n')}\nnews moved {\n  tells show\n  may get lost\n}`);
});

test('no promise is better than what it depends on', () => {
  const refuse = '    without an answer, refuse "No"';
  check(needs(refuse), help());
  check(needs(refuse).replace('help {', 'help { #> 18:too-fast'), help().replace('1 second', '2 seconds'));
  check(needs(refuse).replace('help {', 'help { #> 18:too-sure'), help().replace('99 percent', '98.5 percent'));
  check(needs(refuse).replace('help {', 'help { #> 18:too-fresh'), help().replace('1 minute old', '2 minutes old'));
  check(needs(`    may be 5 minutes old\n${refuse}`), help().replace('1 minute old', '2 minutes old'));
  check(needs(`    may be 1 second old\n${refuse}`).replace('help {', 'help { #> 18:too-fresh'), help());
  // With another plan, being slow or gone is no harm.
  check(needs('    without an answer, leave it out'), help().replace('1 second, 99', '9 seconds, 90'));
});

test('services do not need each other in a circle', () => {
  const refuse = 'without an answer, leave it out';
  check(
    needs(`    ${refuse}`).replace('help {', 'help { #> 9:circle').replace('for everyone', 'for everyone\n  for Other'),
    help(`  needs Mine to look {\n    ${refuse}\n  }\n`),
  );
});

test('all or nothing: every step can be undone', () => {
  const steps = (lines: string) => `service Mine\n${changes(`  all or nothing {\n    needs Other to help\n${lines}  }\n`)}`;
  const rest = '    if one fails, undo all\n    without an answer, refuse "No"\n';
  const helps = (undone: string) => `service Other
offers help {
  for Mine
  takes basket
  safe to repeat
  answers within 1 second, 99 percent of the time
${undone}}`;
  check(steps(rest), helps('  undone by help\n'));
  check(steps(rest).replace('to help', 'to help #> 20:cannot-undo'), helps(''));
  check(steps('').replace('all or nothing {', 'all or nothing { #> 3:needs-plan 3:needs-plan'), helps('  undone by help\n'));
});

test('news: whether it may get lost, who tells it and who follows it', () => {
  const news = (lines: string) => `service Mine\n${changes('  announces moved\n')}\nnews moved {\n  tells show\n${lines}}`;
  const follows = 'service Other\nfollows moved {\n  to see\n}';
  check(news('  may get lost\n  in order for each show\n'), follows);
  check(news('').replace('news moved {', 'news moved { #> 6:needs-promise'), follows);
  check(news('  may get lost\n').replace('news moved {', 'news moved { #> 6:warning-nobody-follows'));
  check(news('  may get lost\n  in order for each seat #> 21:wrong-kind\n'), follows);
  check(news('  may get lost\n').replace('  announces moved\n', '').replace('news moved {', 'news moved { #> 6:never-announced'), follows);
  check('service Mine\nfollows nothing { #> 9:unresolved\n  to see\n}');
});

test('companies', () => {
  const company = (lines: string) => `company Bank {
  we sign in with the secret named "KEY"
  offers pay {
    takes card
    succeeds once for each card
    answers within 1 second, 99 percent of the time
${lines}  }
}`;
  check(company(''));
  check(company('    for customers #> 5:not-ours\n'));
  check(company('').replace('  we sign in with the secret named "KEY"\n', '').replace('company Bank {', 'company Bank { #> 9:needs-secret'));
});

test('a rush: lines, and what stops first', () => {
  const line = (lines: string) => `service Mine\n${changes()}\nwaiting line for change {\n${lines}}`;
  const full = `  one line for each show
  first come, first served
  50 customers in each line have a turn at once
  a turn lasts 10 minutes, or until they change
  people in line see "{place}"
`;
  check(line(full));
  check(line('').replace('line for change {', 'line for change { #> 18:needs-part'));
  check(line(full.replace('each show', 'each seat')).replace('line for change {', 'line for change { #> 18:no-line'));
  // Here nothing is said about `update`.
  check(`service Mine\n${changes().replace('offers change', 'offers update').replace('{', '{ #> 8:needs-rank')}`);
  check(`when there is too much to do {
  first stop {
    help
  }
  never stop {
    help #> 5:ranked-twice
  }
}`.replace('to do {', 'to do { #> 1:needs-part'), help().replace('for Mine', 'for Other').replace('help {', 'help { #> 8:warning-unused'));
});

test('new versions, words and names', () => {
  check('every new version { #> 1:needs-part\n  starts with 1 percent of requests\n}');
  check('codes with a region {\n  parcel, of a seat #> 3:warning-unused 16:no-region\n}');
  check('codes {\n  place #> 3:warning-unused\n}');
  check(`service Mine\n${looks()}\n${looks().replace('look {', 'look { #> 8:duplicate 8:needs-rank')}`);
});
