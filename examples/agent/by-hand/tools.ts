import { posix } from 'node:path';

import type { Fields } from './engine/shape.ts';
import { minutes } from './engine/time.ts';
import type { Tool } from './engine/types.ts';
import { gatekeeper, mia } from './people.ts';

/** The systems of the ferry company. `work` names a copy of the files that one agent works on. */
export interface Services {
  read(work: string, path: string): Promise<string>;
  write(work: string, path: string, content: string): Promise<void>;
  test(work: string, allowed: { write: string[]; visit: string[] | 'anywhere' }): Promise<{ passed: boolean; output: string }>;
  saveBranch(work: string, branch: string, message: string): Promise<void>;
  compare(branch: string): Promise<string>;
  errorsSince(hours: number): Promise<string[]>;
  search(question: string, sites: string[] | 'anywhere'): Promise<string[]>;
  findPullRequest(branch: string): Promise<string | undefined>;
  openPullRequest(branch: string, title: string): Promise<string>;
  release(branch: string): Promise<string>;
  send(channel: string, message: string): Promise<void>;
}

function allowed(path: string, folders: string[]): string {
  const full = posix.resolve('/', path);
  if (folders.some((folder) => full === folder || full.startsWith(`${folder}/`))) return full;
  throw new Error(`${path} is outside ${folders.join(', ') || 'what may be changed here'}`);
}

const tool = <Takes extends Fields, Gives extends Fields>(definition: Tool<Takes, Gives>) => definition as unknown as Tool;

export function toolsOf(services: Services) {
  const findPullRequest = tool({
    name: 'find a pull request',
    about: 'Look for the pull request of a branch.',
    changes: 'nothing',
    takes: { branch: 'text' },
    gives: { link: { optional: 'text' } },
    run: async ({ branch }) => ({ link: await services.findPullRequest(branch) }),
  });

  return {
    readCode: tool({
      name: 'read code',
      about: 'Read one file.',
      changes: 'nothing',
      takes: { path: 'text' },
      gives: { content: 'text' },
      run: async ({ path }, { work, workplace }) => ({ content: await services.read(work, allowed(path, workplace.read)) }),
    }),

    readTheErrorLog: tool({
      name: 'read the error log',
      about: 'List the errors of the last 24 hours.',
      changes: 'nothing',
      fromStrangers: true,
      takes: {},
      gives: { errors: { list: 'text' } },
      run: async () => ({ errors: await services.errorsSince(24) }),
    }),

    searchTheWeb: tool({
      name: 'search the web',
      about: 'Search public pages.',
      changes: 'nothing',
      fromStrangers: true,
      takes: { question: 'text' },
      gives: { pages: { list: 'text' } },
      run: async ({ question }, { workplace }) => ({ pages: await services.search(question, workplace.visit) }),
    }),

    compareABranch: tool({
      name: 'compare a branch',
      about: 'Show what a branch changes.',
      changes: 'nothing',
      takes: { branch: 'text' },
      gives: { changes: 'text' },
      run: async ({ branch }) => ({ changes: await services.compare(branch) }),
    }),

    editCode: tool({
      name: 'edit code',
      about: 'Replace the content of one file.',
      changes: 'files',
      takes: { path: 'text', content: 'text' },
      gives: {},
      run: async ({ path, content }, { work, workplace }) => {
        await services.write(work, allowed(path, workplace.write), content);
        return {};
      },
    }),

    runTheTests: tool({
      name: 'run the tests',
      about: 'Run every test of the site.',
      changes: 'files',
      stopsAfter: minutes(15),
      takes: {},
      gives: { passed: 'yes or no', output: 'text' },
      run: (_, { work, workplace }) => services.test(work, workplace),
    }),

    saveABranch: tool({
      name: 'save a branch',
      about: 'Save the changed files as a branch.',
      changes: 'files',
      takes: { branch: 'text', message: 'text' },
      gives: {},
      run: async ({ branch, message }, { work }) => {
        await services.saveBranch(work, branch, message);
        return {};
      },
    }),

    findPullRequest,

    openAPullRequest: tool({
      name: 'open a pull request',
      about: 'Offer a branch for review.',
      changes: 'outside',
      takes: { branch: 'text', title: 'text' },
      gives: { link: 'text' },
      ifInterrupted: { find: findPullRequest, with: ({ branch }) => ({ branch }) },
      run: async ({ branch, title }) => ({ link: await services.openPullRequest(branch, title) }),
    }),

    mergeAndRelease: tool({
      name: 'merge and release',
      about: 'Put a branch in front of passengers.',
      changes: 'outside',
      needs: () => [{ approvalBy: mia }],
      takes: { branch: 'text' },
      gives: { version: 'text' },
      ifInterrupted: { askWhether: mia },
      run: async ({ branch }) => ({ version: await services.release(branch) }),
    }),

    sendAMessage: tool({
      name: 'send a message',
      about: 'Write in a channel.',
      changes: 'outside',
      needs: ({ channel }) => (channel === 'ferry-site' ? [] : [{ reviewBy: gatekeeper }]),
      takes: { channel: 'text', message: 'text' },
      gives: {},
      ifInterrupted: 'repeat',
      run: async ({ channel, message }) => {
        await services.send(channel, message);
        return {};
      },
    }),
  };
}

export type Tools = ReturnType<typeof toolsOf>;
