import type { DatabaseSync } from 'node:sqlite';

import { allow, type Caller, Failure, get, input, insert, list, remove, type Route, type Row, rules, serve, type Service, update } from '../generator/runtime.ts';
import type { Comment, Issue, IssueHistory, Priority, Project, ProjectHistory, Role, Status, User } from './types.ts';

const readUser = (row: Row): User => ({
  id: row['id'] as number,
  name: row['name'] as string,
  email: row['email'] as string,
  role: row['role'] as Role,
  createdAt: row['createdAt'] as number,
  updatedAt: row['updatedAt'] as number,
});

const readProject = (row: Row): Project => ({
  id: row['id'] as number,
  key: row['key'] as string,
  name: row['name'] as string,
  lead: row['lead'] as number | null,
  archived: row['archived'] === 1,
  createdAt: row['createdAt'] as number,
  updatedAt: row['updatedAt'] as number,
});

const readIssue = (row: Row): Issue => ({
  id: row['id'] as number,
  project: row['project'] as number,
  title: row['title'] as string,
  body: row['body'] as string,
  status: row['status'] as Status,
  priority: row['priority'] as Priority,
  assignee: row['assignee'] as number | null,
  estimate: row['estimate'] as number | null,
  author: row['author'] as number,
  createdAt: row['createdAt'] as number,
  updatedAt: row['updatedAt'] as number,
  deletedAt: row['deletedAt'] as number | null,
});

const readComment = (row: Row): Comment => ({
  id: row['id'] as number,
  issue: row['issue'] as number,
  body: row['body'] as string,
  author: row['author'] as number,
  createdAt: row['createdAt'] as number,
  updatedAt: row['updatedAt'] as number,
});

const readChange = (row: Row) => ({
  id: row['id'] as number,
  action: row['action'] as string,
  by: row['by'] as number,
  at: row['at'] as number,
  changes: JSON.parse(row['changes'] as string) as unknown,
});
const readProjectHistory = (row: Row): ProjectHistory => ({ ...readChange(row), project: row['project'] as number });
const readIssueHistory = (row: Row): IssueHistory => ({ ...readChange(row), issue: row['issue'] as number });

const newUser = {
  name: { rule: rules.string(1, 80) },
  email: { rule: rules.string(0, Infinity, /^[^@ ]+@[^@ ]+$/) },
  role: { rule: rules.oneOf(['admin', 'member', 'guest']), given: true },
};

const changeProject = {
  name: { rule: rules.string(1, 80) },
  lead: { rule: rules.int(), optional: true, ref: 'users' },
  archived: { rule: rules.bool, given: true },
};
const newProject = { ...changeProject, key: { rule: rules.string(0, Infinity, /^[A-Z]{2,5}$/) } };

const changeIssue = {
  title: { rule: rules.string(1, 200) },
  body: { rule: rules.string(0, 10000), given: true },
  priority: { rule: rules.oneOf(['low', 'normal', 'high']), given: true },
  assignee: { rule: rules.int(), optional: true, ref: 'users' },
  estimate: { rule: rules.int(1, 100), optional: true },
};
const newIssue = { ...changeIssue, project: { rule: rules.int(), ref: 'projects' } };

const changeComment = { body: { rule: rules.string(1, 5000) } };
const newComment = { ...changeComment, issue: { rule: rules.int(), ref: 'issues' } };

const admin = (me: Caller) => me.role === 'admin';
const staff = (me: Caller) => admin(me) || me.role === 'member';
const anyone = (me: Caller) => staff(me) || me.role === 'guest';

export function service(db: DatabaseSync, identify: (request: Request) => Caller | null, now: () => number = Date.now): Service {
  const stamps = () => ({ createdAt: now(), updatedAt: now() });
  const touch = () => ({ updatedAt: now() });
  const logProject = (me: Caller, project: unknown, action: string, changes: Row = {}) =>
    insert(db, 'project_history', { project, action, by: me.id, at: now(), changes });
  const logIssue = (me: Caller, issue: unknown, action: string, changes: Row = {}) =>
    insert(db, 'issue_history', { issue, action, by: me.id, at: now(), changes });

  const move = (action: string, from: Status[], to: Status) => (me: Caller, id: number) => {
    const row = get(db, 'issues', id);
    allow(staff(me));
    if (!from.includes(row['status'] as Status)) throw new Failure(409, 'wrong state');
    return readIssue(update(db, 'issues', row, { status: to }, touch(), (changes) => logIssue(me, id, action, changes)));
  };

  const routes: Route[] = [
    ['GET', '/users', (me, _, __, query) => {
      allow(anyone(me));
      return list(db, 'users', query, ['email'], false, readUser);
    }],
    ['GET', '/users/:id', (me, id) => {
      allow(anyone(me));
      return readUser(get(db, 'users', id));
    }],
    ['POST', '/users', (me, _, body) => {
      allow(admin(me));
      return readUser(insert(db, 'users', { role: 'member', ...input(db, body, newUser, true), ...stamps() }));
    }],
    ['PATCH', '/users/:id', (me, id, body) => {
      const row = get(db, 'users', id);
      allow(admin(me));
      return readUser(update(db, 'users', row, input(db, body, newUser, false), touch()));
    }],
    ['DELETE', '/users/:id', (me, id) => {
      get(db, 'users', id);
      allow(admin(me));
      remove(db, 'users', id);
    }],

    ['GET', '/projects', (me, _, __, query) => {
      allow(anyone(me));
      return list(db, 'projects', query, ['key'], false, readProject);
    }],
    ['GET', '/projects/:id', (me, id) => {
      allow(anyone(me));
      return readProject(get(db, 'projects', id));
    }],
    ['POST', '/projects', (me, _, body) => {
      allow(admin(me));
      const row = insert(db, 'projects', { archived: false, ...input(db, body, newProject, true), ...stamps() });
      logProject(me, row['id'], 'create');
      return readProject(row);
    }],
    ['PATCH', '/projects/:id', (me, id, body) => {
      const row = get(db, 'projects', id);
      allow(admin(me) || row['lead'] === me.id);
      const values = input(db, body, changeProject, false);
      return readProject(update(db, 'projects', row, values, touch(), (changes) => logProject(me, id, 'update', changes)));
    }],
    ['DELETE', '/projects/:id', (me, id) => {
      get(db, 'projects', id);
      allow(admin(me));
      remove(db, 'projects', id);
    }],
    ['GET', '/project-history', (me, _, __, query) => {
      allow(anyone(me));
      return list(db, 'project_history', query, ['project'], false, readProjectHistory);
    }],
    ['GET', '/project-history/:id', (me, id) => {
      allow(anyone(me));
      return readProjectHistory(get(db, 'project_history', id));
    }],

    ['GET', '/issues', (me, _, __, query) => {
      allow(anyone(me));
      return list(db, 'issues', query, ['project', 'status', 'assignee'], true, readIssue);
    }],
    ['GET', '/issues/:id', (me, id) => {
      allow(anyone(me));
      return readIssue(get(db, 'issues', id));
    }],
    ['POST', '/issues', (me, _, body) => {
      allow(staff(me));
      const values = input(db, body, newIssue, true);
      const row = insert(db, 'issues', { body: '', priority: 'normal', ...values, status: 'open', author: me.id, ...stamps() });
      logIssue(me, row['id'], 'create');
      return readIssue(row);
    }],
    ['PATCH', '/issues/:id', (me, id, body) => {
      const row = get(db, 'issues', id);
      allow(admin(me) || row['author'] === me.id);
      const values = input(db, body, changeIssue, false);
      return readIssue(update(db, 'issues', row, values, touch(), (changes) => logIssue(me, id, 'update', changes)));
    }],
    ['POST', '/issues/:id/start', move('start', ['open'], 'active')],
    ['POST', '/issues/:id/finish', move('finish', ['active'], 'done')],
    ['POST', '/issues/:id/reopen', move('reopen', ['active', 'done'], 'open')],
    ['DELETE', '/issues/:id', (me, id) => {
      const row = get(db, 'issues', id);
      allow(admin(me) || row['author'] === me.id);
      update(db, 'issues', row, { deletedAt: now() }, {});
      logIssue(me, id, 'delete');
    }],
    ['POST', '/issues/:id/restore', (me, id) => {
      const row = get(db, 'issues', id, true);
      allow(admin(me) || row['author'] === me.id);
      logIssue(me, id, 'restore');
      return readIssue(update(db, 'issues', row, { deletedAt: null }, {}));
    }],
    ['GET', '/issue-history', (me, _, __, query) => {
      allow(anyone(me));
      return list(db, 'issue_history', query, ['issue'], false, readIssueHistory);
    }],
    ['GET', '/issue-history/:id', (me, id) => {
      allow(anyone(me));
      return readIssueHistory(get(db, 'issue_history', id));
    }],

    ['GET', '/comments', (me, _, __, query) => {
      allow(anyone(me));
      return list(db, 'comments', query, ['issue'], false, readComment);
    }],
    ['GET', '/comments/:id', (me, id) => {
      allow(anyone(me));
      return readComment(get(db, 'comments', id));
    }],
    ['POST', '/comments', (me, _, body) => {
      allow(staff(me));
      return readComment(insert(db, 'comments', { ...input(db, body, newComment, true), author: me.id, ...stamps() }));
    }],
    ['PATCH', '/comments/:id', (me, id, body) => {
      const row = get(db, 'comments', id);
      allow(admin(me) || row['author'] === me.id);
      return readComment(update(db, 'comments', row, input(db, body, changeComment, false), touch()));
    }],
    ['DELETE', '/comments/:id', (me, id) => {
      const row = get(db, 'comments', id);
      allow(admin(me) || row['author'] === me.id);
      remove(db, 'comments', id);
    }],
  ];
  return serve(db, routes, identify);
}
