// Every mistake is reported with its code where it was made. A case marks each
// expected code and its column after `#>` on the line it is reported on;
// nothing else may be reported.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';

const file = join(import.meta.dirname, 'test.delight');

function check(body: string, imported?: string): void {
  const expected: string[] = [];
  const source = `use "./protocol"${imported === undefined ? '' : ' import "other.delight"'}\nprotocol p {\n${body}\n}\n`
    .split('\n')
    .map((line, i) => {
      const [code, marks = ''] = line.split('#>');
      for (const mark of marks.split(/\s+/).filter(Boolean)) expected.push(`${i + 1}:${mark}`);
      return code!.trimEnd();
    })
    .join('\n');
  const read = () => `use "./protocol"\nprotocol other {\n${imported}\n}\n`;
  const actual = compile(source, { file, read }).diagnostics.map(
    (d) => `${d.range.start.line}:${d.range.start.column}:${d.severity === 'warning' ? 'warning-' : ''}${d.code}`,
  );
  assert.deepEqual(actual.sort(), expected.sort(), source);
}

/** A stage in which the client may send `ping` and ask to `stop`. */
const stage = `
  stage on {
    client may ask to {
      stop -> closed
    }
    client may send {
      ping
    }
  }`;
const stop = `
  request stop {
    answer within 5 seconds
    cannot fail
  }`;
const ping = `
  message ping {
    1 size is a whole number
    some may be lost
    at most 5 per second
  }`;
const numbers = `
  numbers on the wire {
    1 stop
    2 ping
  }`;

test('a protocol with no mistakes', () => {
  check(stage + stop + ping + numbers);
});

test('over several files', () => {
  check(stage + numbers, stop + ping);
});

test('syntax', () => {
  check('stage a { client may shout { b } } #> 22:syntax');
  check('message a { 1 b is number } #> 20:syntax');
  check('message a { b is text } #> 13:syntax');
  check('connection { speaks version 1 } #> 31:syntax');
  // Stages come first.
  check(`message a { } stage b { } #> 15:syntax`);
});

test('requests without an answer, or without errors', () => {
  check(`${stage}
  request stop { #> 11:no-answer 11:no-errors
  }${ping}${numbers}`);
  check(`${stage}
  request stop { #> 11:contradiction
    answer within 5 seconds
    errors {
      1 busy
    }
    cannot fail
  }${ping}${numbers}`);
  check(`${stage}
  request stop { #> 11:no-errors
    answer within 5 seconds
    errors {
      number 1 is no longer used
    }
  }${ping}${numbers}`);
});

test('answers in parts need a pause, and others have none', () => {
  check(`${stage}
  request stop { #> 11:no-pause
    answer in parts, each within 5 seconds {
      1 size is a whole number
    }
    cannot fail
  }${ping}${numbers}`);
  check(`${stage}
  request stop {
    answer within 5 seconds
    pause after 8 unread parts #> 17:contradiction
    cannot fail
  }${ping}${numbers}`);
});

test('what a message promises', () => {
  check(`${stage}${stop}
  message ping { #> 11:no-promise
    at most 5 per second
  }${numbers}`);
  check(`${stage}${stop}
  message ping {
    some may be lost
    every one arrives, in order #> 5:duplicate
    at most 5 per second
    is sent before others #> 5:contradiction
  }${numbers}`);
  check(`${stage}${stop}
  message ping {
    1 who is a whole number, optional
    2 where is text, at most 5 characters, new in version 2
    only the latest matters, for each who #> 39:may-be-missing
    at most 5 per second
  }${numbers}`);
  check(`${stage}${stop}
  message ping {
    only the latest matters, for each what #> 39:unresolved
    at most 5 per second
  }${numbers}`);
});

test('limits', () => {
  check(`
  stage on {
    client may ask to {
      stop -> closed
    }
    client may send {
      ping #> 7:no-rate
    }
    server may send {
      ping
    }
  }${stop}
  message ping {
    1 name is text #> 15:no-size
    2 names is a list, each text #> 16:no-size 29:no-size
    some may be lost
  }${numbers}`);
});

test('messages and requests that no stage allows', () => {
  check(`${stage}${stop}${ping}
  request go { #> 11:never-asked 11:no-number
    answer within 5 seconds
    cannot fail
  }
  message pong { #> 11:never-sent 11:no-number
    some may be lost
  }${numbers}`);
});

test('ways in and out of a stage', () => {
  check(`
  stage on {
    client may ask to {
      stop -> of #> 15:unresolved
    }
    client may send {
      ping
    }
  }
  stage off { #> 9:unreachable 9:dead-end
    client may send {
      ping
    }
  }${stop}${ping}${numbers}`);
  check(`
  stage on {
    client may ask to {
      stop -> closed
    }
    client may send {
      ping
    }
    closes after 5 seconds in this stage
    server may send {
      pong -> off
    }
  }
  stage off {
    closes after 5 seconds in this stage
    closes after 6 seconds in this stage #> 18:duplicate
  }${stop}${ping}
  message pong { #> 11:no-number
    every one arrives, in order
  }${numbers}`);
  check(`
  stage closed { #> 9:closed
    client may ask to {
      stop -> closed
    }
    client may send {
      ping
    }
  }${stop}${ping}${numbers}`);
});

test('only one side ends a stage', () => {
  check(`
  stage on { #> 9:two-deciders
    client may ask to {
      stop -> closed
    }
    client may send {
      ping -> closed #> 7:uncertain-stage
    }
  }${stop}${ping}${numbers}`);
  // The answer to the client and the message are both the server's.
  check(`
  stage on {
    client may ask to {
      stop -> closed
    }
    server may send {
      ping -> closed
    }
  }${stop}${ping.replace('some may be lost', 'every one arrives, in order')}${numbers}`);
});

test('a number means one thing for ever', () => {
  check(`${stage}
  request stop {
    answer within 5 seconds {
      1 size is a whole number
      1 width is a whole number #> 7:number-reused
    }
    errors {
      1 busy
      1 broken #> 7:number-reused
      0 tired #> 7:number-reserved
    }
  }
  message ping {
    1 size is a whole number
    number 2 is no longer used
    2 width is a whole number #> 5:number-reused
    3 width is a whole number #> 7:duplicate
    some may be lost
    at most 5 per second
  }
  numbers on the wire {
    1 stop
    1 ping #> 5:number-reused
    2 pong #> 7:unresolved
    3 ping #> 7:duplicate
  }`);
});

test('things', () => {
  check(`${stage}${stop}
  message ping {
    1 by is a person
    2 at is a place #> 15:unresolved
    some may be lost
    at most 5 per second
  }
  a person has {
    1 age is a whole number
  }
  an animal has { #> 6:warning-unused
    1 age is a whole number
  }${numbers}`);
});

const lost = (again: string) => `${stage}${stop}${ping}${numbers}
  when the connection is lost {
    client tries again { ${again}
    }
    both sides continue where they stopped {
      within 5 minutes
      with at most 10 messages waiting
    }
    otherwise, both sides start over
  }`;

test('trying again', () => {
  check(lost(`
      after 1 second
      up to 50 percent sooner, at random
      at most 5 times`));
  check(lost('#> 5:no-limit 5:no-wait 5:warning-no-jitter'));
  check(lost('at most 5 times').replace('times', 'times #> 5:no-wait 5:warning-no-jitter'));
});

test('every broken rule has an answer', () => {
  check(`${stage}${stop}${ping}${numbers}
  when the other side breaks the rules { #> 3:no-reaction 3:no-reaction 3:no-reaction
    ignore {
      unknown message
    }
    close the connection for good {
      unknown message #> 7:duplicate
      unreadable message
      message too large
    }
  }`);
});

test('names', () => {
  check(`${stage}${stop}${ping}
  message stop { #> 11:duplicate 11:never-sent 11:no-number
    some may be lost
  }
  message on { #> 11:never-sent
    some may be lost
  }
  numbers on the wire {
    1 stop
    2 ping
    3 on
  }`);
  check(`
  stage on {
    client may ask to {
      stop -> closed
      ping #> 7:wrong-kind
    }
    client may send {
      ping
    }
  }${stop}${ping}${numbers}`);
});

test('what the checks cannot see', () => {
  // Two stages that lead only to each other, a version that nobody speaks, and an
  // error that ends a stage which the client can end too.
  check(`
  stage on {
    client may send {
      ping -> off
    }
    server may ask to {
      stop
    }
  }
  stage off {
    client may send {
      ping -> on
    }
  }
  request stop {
    answer within 5 seconds
    errors {
      1 busy -> off
    }
  }
  message ping {
    1 size is a whole number, new in version 9
    every one arrives, in order
    at most 5 per second
  }${numbers}`);
});

test('what leads to another stage must arrive', () => {
  check(`
  stage on {
    client may send {
      ping -> closed #> 7:uncertain-stage
    }
    server may ask to {
      stop
    }
  }${stop}
  message ping {
    every one arrives, in order
    at most 5 per second
    new in version 2
  }${numbers}`);
});
