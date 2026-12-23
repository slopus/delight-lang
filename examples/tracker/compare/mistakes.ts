// The same kinds of mistake put into the service written by hand and into tracker.delight.
// Where the program has no place for one, `program` says why not.

import type { Edit } from './changes.ts';

export interface Mistake {
  title: string;
  byHand: Edit;
  program: Edit | string;
}

const types = 'by-hand/types.ts';
const schema = 'by-hand/schema.ts';
const service = 'by-hand/service.ts';
const client = 'by-hand/client.ts';
const program = 'tracker.delight';

export const mistakes: Mistake[] = [
  // A name or a value that does not fit.
  {
    title: 'A type is misspelled',
    byHand: [types, '  priority?: Priority;', '  priority?: Prioity;'],
    program: [program, 'priority: Priority', 'priority: Prioity'],
  },
  {
    title: 'A step goes to a state that does not exist',
    byHand: [service, "move('start', ['open'], 'active')", "move('start', ['open'], 'actve')"],
    program: [program, 'open -> active', 'open -> actve'],
  },
  {
    title: 'A default is not one of the values',
    byHand: [service, "priority: 'normal', ...values", "priority: 'medium', ...values"],
    program: [program, 'Priority = normal', 'Priority = medium'],
  },
  {
    title: 'A rule for text is on a number',
    byHand: [service, 'estimate: { rule: rules.int(1, 100)', 'estimate: { rule: rules.string(1, 100)'],
    program: [program, 'Int? range(1, 100)', 'Int? length(1, 100)'],
  },
  {
    title: 'An index is on a column that does not exist',
    byHand: [schema, 'ON issues (assignee)', 'ON issues (asignee)'],
    program: [program, 'index assignee', 'index asignee'],
  },
  {
    title: 'A permission names a role that does not exist',
    byHand: [service, "me.role === 'member'", "me.role === 'membr'"],
    program: [program, 'allow create, start, finish, reopen: admin | member', 'allow create, start, finish, reopen: admin | membr'],
  },
  {
    title: "A permission names an owner's column that does not exist",
    byHand: [service, "row['lead'] === me.id", "row['leader'] === me.id"],
    program: [program, 'admin | lead', 'admin | leader'],
  },
  // Something is left out.
  {
    title: 'No step leaves a state',
    byHand: [service, "['active', 'done'], 'open'", "['active'], 'open'"],
    program: [program, 'reopen: active | done -> open', 'reopen: active -> open'],
  },
  {
    title: 'A step has no permission',
    byHand: [service, "    allow(staff(me));\n    if (!from", '    if (!from'],
    program: [program, 'start, finish, reopen: admin', 'start, finish: admin'],
  },
  {
    title: 'An action has no permission',
    byHand: [service, "      get(db, 'projects', id);\n      allow(admin(me));", "      get(db, 'projects', id);"],
    program: 'an action without `allow` has no route',
  },
  {
    title: 'A change is not in the history',
    byHand: [service, "      logIssue(me, id, 'delete');\n", ''],
    program: '`derive history` covers every action',
  },
  {
    title: 'A list shows what is in the trash',
    byHand: [service, "'assignee'], true, readIssue", "'assignee'], false, readIssue"],
    program: '`derive trash` covers every query',
  },
  {
    title: 'A change does not set when it was made',
    byHand: [service, 'input(db, body, changeComment, false), touch()', 'input(db, body, changeComment, false), {}'],
    program: '`touch` is on the column',
  },
  {
    title: 'A reference is not checked',
    byHand: [service, "{ rule: rules.int(), ref: 'issues' }", '{ rule: rules.int() }'],
    program: 'its type is the entity',
  },
  // The same thing is said in two places, and one is wrong.
  {
    title: 'A column is not in the table',
    byHand: [schema, '  estimate INTEGER,\n', ''],
    program: 'a column is written once',
  },
  {
    title: 'A column is not read from the row',
    byHand: [service, "  estimate: row['estimate'] as number | null,\n", ''],
    program: 'a column is written once',
  },
  {
    title: "A value is read from another column",
    byHand: [service, "assignee: row['assignee']", "assignee: row['author']"],
    program: 'a column is written once',
  },
  {
    title: 'A value is missing in the database',
    byHand: [schema, "('low', 'normal', 'high')", "('low', 'normal')"],
    program: 'an enum is written once',
  },
  {
    title: "The client calls a path the server does not have",
    byHand: [client, "('/project-history')", "('/projects-history')"],
    program: 'the path comes from the name',
  },
  // It says something else than was meant.
  {
    title: 'The wrong role is allowed',
    byHand: [service, "get(db, 'projects', id);\n      allow(admin(me));", "get(db, 'projects', id);\n      allow(staff(me));"],
    program: [program, 'allow create, delete: admin', 'allow create, delete: admin | member'],
  },
  {
    title: 'A limit is wrong',
    byHand: [service, 'rules.string(1, 200)', 'rules.string(1, 20)'],
    program: [program, 'length(1, 200)', 'length(1, 20)'],
  },
  {
    title: 'A column can be changed that should not',
    byHand: [service, "const newIssue = { ...changeIssue, project: { rule: rules.int(), ref: 'projects' } };", "const newIssue = Object.assign(changeIssue, { project: { rule: rules.int(), ref: 'projects' } });"],
    program: [program, 'project: Project fixed cascade\n  title', 'project: Project cascade\n  title'],
  },
];
