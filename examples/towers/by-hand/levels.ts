import type { EnemyName, Group, Level } from './content.ts';

/** Several enemies at an even pace: `count` of them, `every` so many seconds, for each start. */
const come = (enemy: EnemyName, from: string, starts: number[], count = 1, every = 0): Group => ({
  enemy,
  from,
  at: starts.flatMap((start) => Array.from({ length: count }, (_, i) => start + i * every)),
});

// `#` path, `*` goal, `+` place to build, `%` blocked place to build, `A` and `B` entrances.
export const LEVELS: Level[] = [
  {
    name: 'The Pier',
    map: `
~~~~~~~~~~~~~~~~~~~~~~
~~~~  +      ~~~~~~~~~
A#######  +  ~~~~~~~~~
~   +  #     ~~~~~~~~~
~  +   #  +  +  ~~~~~~
~      ##########  ~~~
~~  %    +  +   #  ~~~
~~~~     %   +  #####*
~~~~~~~~         ~~~~~
~~~~~~~~~~~~~~~~~~~~~~`,
    money: 150,
    towers: ['lamp', 'bell', 'iceHouse', 'harpoon'],
    waves: [
      { name: 'First fog', lasts: 10, groups: [come('wisp', 'A', [0], 5, 2)] },
      { name: 'Thicker', lasts: 15, groups: [come('wisp', 'A', [0, 10], 5, 1)] },
      {
        name: 'Something quick',
        lasts: 15,
        groups: [come('wisp', 'A', [0], 5, 2), come('skimmer', 'A', [10], 5, 1)],
      },
      {
        name: 'Shells',
        lasts: 15,
        groups: [come('barnacle', 'A', [0, 5, 10]), come('wisp', 'A', [2.5, 7.5, 12.5], 3, 1)],
      },
      {
        name: 'The gulls',
        lasts: 15,
        groups: [come('skimmer', 'A', [0, 10], 4, 0.5), come('gullShade', 'A', [5], 4, 1.5)],
      },
      {
        name: 'The barge',
        lasts: 20,
        groups: [come('wisp', 'A', [0, 15], 5, 1), come('barge', 'A', [5]), come('barnacle', 'A', [10], 3, 2)],
      },
    ],
  },
  {
    name: 'Fishmarket',
    map: `
~~ A ~~~~~~~~~~~~~~~~~
~  #  +     %   ~~~~~~
~ +#####  +     ~~~~~~
~      #     +  ~~~~~~
~  % + #########  ~~~~
~       +   +  #  ~~~~
~  +########   ####* ~
~   #  +   # + #  ~~~~
B####  +   #####  ~~~~
~      %     +  ~~~~~~
~~~~~~~~~~~~~~~~~~~~~~`,
    money: 220,
    towers: ['lamp', 'bell', 'iceHouse', 'harpoon', 'mirror', 'firePot'],
    waves: [
      {
        name: 'From both sides',
        lasts: 15,
        groups: [come('wisp', 'A', [0, 10], 5, 1), come('wisp', 'B', [5], 5, 1)],
      },
      {
        name: 'Question and answer',
        lasts: 15,
        groups: [
          come('skimmer', 'A', [0, 5], 3, 0.5),
          come('skimmer', 'B', [2.5, 7.5], 3, 0.5),
          come('barnacle', 'A', [10], 3, 2),
        ],
      },
      {
        name: 'What breaks, multiplies',
        lasts: 15,
        groups: [come('murk', 'A', [0], 4, 2.5), come('murk', 'B', [10], 2, 2.5)],
      },
      {
        name: 'Too quiet',
        lasts: 15,
        groups: [come('hush', 'B', [0], 10, 1.5), come('wisp', 'A', [5], 10, 1)],
      },
      {
        name: 'A kind stranger',
        lasts: 15,
        groups: [come('barnacle', 'A', [0, 10], 4, 1.5), come('drifter', 'A', [2, 12])],
      },
      {
        name: 'Wings over the stalls',
        lasts: 15,
        groups: [
          come('gullShade', 'A', [0, 2, 4, 10, 12, 14], 2, 0.5),
          come('gullShade', 'B', [5, 7, 9], 2, 0.5),
        ],
      },
      {
        name: 'Market day',
        lasts: 20,
        groups: [
          come('barge', 'A', [0, 10]),
          come('murk', 'B', [1, 11], 3, 1.5),
          come('skimmer', 'A', [5, 15], 10, 0.5),
          come('drifter', 'B', [7, 17]),
        ],
      },
    ],
  },
  {
    name: 'Breakwater',
    map: `
~~~~~~~~~~~~~~~~~~~~~~
A########    +  %  ~~~
~  +    #  +       ~~~
~       #  ######  ~~~
~  ######  #    # +~~~
~  #  +    # +  #  ~~~
~+ #       #    #  ~~~
~  ######### +  ####*~
~     +         #  ~~~
~~  %    +  +   #+ ~~~
~~~~~~~~~~~~~~~ B ~~~~`,
    money: 300,
    towers: ['lamp', 'bell', 'iceHouse', 'harpoon', 'mirror', 'firePot', 'searchlight'],
    waves: [
      {
        name: 'The long way round',
        lasts: 15,
        groups: [come('wisp', 'A', [0], 10, 1), come('barnacle', 'A', [10], 4, 1.5)],
      },
      {
        name: 'Did you see that?',
        lasts: 15,
        groups: [come('lurker', 'A', [0], 4, 2.5), come('skimmer', 'A', [10], 5, 1)],
      },
      {
        name: 'The back door',
        lasts: 15,
        groups: [come('murk', 'A', [0], 7, 1.5), come('wisp', 'B', [10], 3, 2)],
      },
      {
        name: 'Silence',
        lasts: 20,
        groups: [
          come('hush', 'A', [0, 2, 4, 10, 12, 14], 2, 0.5),
          come('lurker', 'A', [5, 15], 2, 2.5),
          come('gullShade', 'B', [15, 17, 19], 2, 0.5),
        ],
      },
      {
        name: 'Two barges',
        lasts: 20,
        groups: [come('barge', 'A', [0, 5]), come('drifter', 'A', [2.5, 7.5]), come('skimmer', 'A', [10], 20, 0.5)],
      },
      {
        name: 'Everything at once',
        lasts: 20,
        groups: [
          come('barnacle', 'A', [0], 14, 1.5),
          come('gullShade', 'A', [5, 7, 9, 15, 17, 19], 2, 0.5),
          come('lurker', 'B', [5, 15]),
          come('drifter', 'A', [2, 12]),
        ],
      },
      {
        name: 'The Undertow',
        lasts: 20,
        groups: [
          come('undertow', 'A', [0]),
          come('murk', 'A', [6, 16], 3, 1.5),
          come('hush', 'A', [10, 15], 4, 0.5),
        ],
      },
    ],
  },
];
