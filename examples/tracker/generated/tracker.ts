// Generated from tracker.delight. Do not edit.

import type { DatabaseSync } from 'node:sqlite';

import { allow, type Caller, caller, Failure, get, input, insert, list, type Page, remove, type Route, type Row, rules, serve, type Service, toQuery, update } from '../generator/runtime.ts';

export type Role = 'admin' | 'member' | 'guest';
export type Status = 'open' | 'active' | 'done';
export type Priority = 'low' | 'normal' | 'high';

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  createdAt: number;
  updatedAt: number;
}

export interface NewUser {
  name: string;
  email: string;
  role?: Role;
}

export type UserChanges = Partial<Omit<NewUser, never>>;

export interface UserQuery {
  email?: string;
  after?: number;
  limit?: number;
}

export interface Project {
  id: number;
  key: string;
  name: string;
  lead: number | null;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface NewProject {
  key: string;
  name: string;
  lead?: number | null;
  archived?: boolean;
}

export type ProjectChanges = Partial<Omit<NewProject, 'key'>>;

export interface ProjectQuery {
  key?: string;
  after?: number;
  limit?: number;
}

export interface Issue {
  id: number;
  project: number;
  title: string;
  body: string;
  status: Status;
  priority: Priority;
  assignee: number | null;
  estimate: number | null;
  createdAt: number;
  updatedAt: number;
  author: number;
  deletedAt: number | null;
}

export interface NewIssue {
  project: number;
  title: string;
  body?: string;
  priority?: Priority;
  assignee?: number | null;
  estimate?: number | null;
}

export type IssueChanges = Partial<Omit<NewIssue, 'project'>>;

export interface IssueQuery {
  project?: number;
  status?: Status;
  assignee?: number;
  after?: number;
  limit?: number;
}

export interface Comment {
  id: number;
  issue: number;
  body: string;
  createdAt: number;
  updatedAt: number;
  author: number;
}

export interface NewComment {
  issue: number;
  body: string;
}

export type CommentChanges = Partial<Omit<NewComment, 'issue'>>;

export interface CommentQuery {
  issue?: number;
  after?: number;
  limit?: number;
}

/** What happened to each Project. */
export interface ProjectHistory {
  id: number;
  project: number;
  action: string;
  by: number;
  at: number;
  changes: unknown;
}

export interface ProjectHistoryQuery {
  project?: number;
  after?: number;
  limit?: number;
}

/** What happened to each Issue. */
export interface IssueHistory {
  id: number;
  issue: number;
  action: string;
  by: number;
  at: number;
  changes: unknown;
}

export interface IssueHistoryQuery {
  issue?: number;
  after?: number;
  limit?: number;
}

export const schema = `
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "role" TEXT NOT NULL CHECK ("role" IN ('admin', 'member', 'guest')),
  "createdAt" INTEGER NOT NULL,
  "updatedAt" INTEGER NOT NULL
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  "key" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "lead" INTEGER REFERENCES users,
  "archived" INTEGER NOT NULL,
  "createdAt" INTEGER NOT NULL,
  "updatedAt" INTEGER NOT NULL
);

CREATE TABLE issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  "project" INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL CHECK ("status" IN ('open', 'active', 'done')),
  "priority" TEXT NOT NULL CHECK ("priority" IN ('low', 'normal', 'high')),
  "assignee" INTEGER REFERENCES users,
  "estimate" INTEGER,
  "createdAt" INTEGER NOT NULL,
  "updatedAt" INTEGER NOT NULL,
  "author" INTEGER NOT NULL REFERENCES users,
  "deletedAt" INTEGER
);
CREATE INDEX issues_project_status ON issues ("project", "status");
CREATE INDEX issues_assignee ON issues ("assignee");

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  "issue" INTEGER NOT NULL REFERENCES issues ON DELETE CASCADE,
  "body" TEXT NOT NULL,
  "createdAt" INTEGER NOT NULL,
  "updatedAt" INTEGER NOT NULL,
  "author" INTEGER NOT NULL REFERENCES users
);
CREATE INDEX comments_issue ON comments ("issue");

CREATE TABLE project_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  "project" INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,
  "action" TEXT NOT NULL,
  "by" INTEGER NOT NULL REFERENCES users,
  "at" INTEGER NOT NULL,
  "changes" TEXT NOT NULL
);
CREATE INDEX project_history_project ON project_history ("project");

CREATE TABLE issue_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  "issue" INTEGER NOT NULL REFERENCES issues ON DELETE CASCADE,
  "action" TEXT NOT NULL,
  "by" INTEGER NOT NULL REFERENCES users,
  "at" INTEGER NOT NULL,
  "changes" TEXT NOT NULL
);
CREATE INDEX issue_history_issue ON issue_history ("issue");
`;

const readUser = (row: Row): User => ({
  id: row['id'] as number,
  name: row['name'] as string,
  email: row['email'] as string,
  role: row['role'] as Role,
  createdAt: row['createdAt'] as number,
  updatedAt: row['updatedAt'] as number,
});

const changeUser = {
  name: { rule: rules.string(1, 80) },
  email: { rule: rules.string(0, Infinity, new RegExp('^[^@ ]+@[^@ ]+$')) },
  role: { rule: rules.oneOf(['admin', 'member', 'guest']), given: true },
};
const newUser = {
  ...changeUser,
};

const readProject = (row: Row): Project => ({
  id: row['id'] as number,
  key: row['key'] as string,
  name: row['name'] as string,
  lead: row['lead'] as number | null,
  archived: row['archived'] === 1,
  createdAt: row['createdAt'] as number,
  updatedAt: row['updatedAt'] as number,
});

const changeProject = {
  name: { rule: rules.string(1, 80) },
  lead: { rule: rules.int(), optional: true, ref: 'users' },
  archived: { rule: rules.bool, given: true },
};
const newProject = {
  ...changeProject,
  key: { rule: rules.string(0, Infinity, new RegExp('^[A-Z]{2,5}$')) },
};

const readIssue = (row: Row): Issue => ({
  id: row['id'] as number,
  project: row['project'] as number,
  title: row['title'] as string,
  body: row['body'] as string,
  status: row['status'] as Status,
  priority: row['priority'] as Priority,
  assignee: row['assignee'] as number | null,
  estimate: row['estimate'] as number | null,
  createdAt: row['createdAt'] as number,
  updatedAt: row['updatedAt'] as number,
  author: row['author'] as number,
  deletedAt: row['deletedAt'] as number | null,
});

const changeIssue = {
  title: { rule: rules.string(1, 200) },
  body: { rule: rules.string(0, 10000), given: true },
  priority: { rule: rules.oneOf(['low', 'normal', 'high']), given: true },
  assignee: { rule: rules.int(), optional: true, ref: 'users' },
  estimate: { rule: rules.int(1, 100), optional: true },
};
const newIssue = {
  ...changeIssue,
  project: { rule: rules.int(), ref: 'projects' },
};

const readComment = (row: Row): Comment => ({
  id: row['id'] as number,
  issue: row['issue'] as number,
  body: row['body'] as string,
  createdAt: row['createdAt'] as number,
  updatedAt: row['updatedAt'] as number,
  author: row['author'] as number,
});

const changeComment = {
  body: { rule: rules.string(1, 5000) },
};
const newComment = {
  ...changeComment,
  issue: { rule: rules.int(), ref: 'issues' },
};

const readProjectHistory = (row: Row): ProjectHistory => ({
  id: row['id'] as number,
  project: row['project'] as number,
  action: row['action'] as string,
  by: row['by'] as number,
  at: row['at'] as number,
  changes: JSON.parse(row['changes'] as string),
});

const readIssueHistory = (row: Row): IssueHistory => ({
  id: row['id'] as number,
  issue: row['issue'] as number,
  action: row['action'] as string,
  by: row['by'] as number,
  at: row['at'] as number,
  changes: JSON.parse(row['changes'] as string),
});

export function service(db: DatabaseSync, identify: (request: Request) => Caller | null, now: () => number = Date.now): Service {
  const routes: Route[] = [
    ['GET', '/users', (me, _, __, query) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return list(db, 'users', query, ['email'], false, readUser);
    }],
    ['GET', '/users/:id', (me, id) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return readUser(get(db, 'users', id));
    }],
    ['POST', '/users', (me, _, body) => {
      allow(me.role === 'admin');
      return readUser(insert(db, 'users', { role: 'member', createdAt: now(), updatedAt: now(), ...input(db, body, newUser, true) }));
    }],
    ['PATCH', '/users/:id', (me, id, body) => {
      const row = get(db, 'users', id);
      allow(me.role === 'admin');
      return readUser(update(db, 'users', row, input(db, body, changeUser, false), { updatedAt: now() }));
    }],
    ['DELETE', '/users/:id', (me, id) => {
      const row = get(db, 'users', id);
      allow(me.role === 'admin');
      remove(db, 'users', id);
    }],
    ['GET', '/projects', (me, _, __, query) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return list(db, 'projects', query, ['key'], false, readProject);
    }],
    ['GET', '/projects/:id', (me, id) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return readProject(get(db, 'projects', id));
    }],
    ['POST', '/projects', (me, _, body) => {
      allow(me.role === 'admin');
      const row = insert(db, 'projects', { archived: false, createdAt: now(), updatedAt: now(), ...input(db, body, newProject, true) });
      insert(db, 'project_history', { project: row['id'], action: 'create', by: me.id, at: now(), changes: {} });
      return readProject(row);
    }],
    ['DELETE', '/projects/:id', (me, id) => {
      const row = get(db, 'projects', id);
      allow(me.role === 'admin');
      remove(db, 'projects', id);
    }],
    ['PATCH', '/projects/:id', (me, id, body) => {
      const row = get(db, 'projects', id);
      allow(me.role === 'admin' || row['lead'] === me.id);
      return readProject(update(db, 'projects', row, input(db, body, changeProject, false), { updatedAt: now() }, (changes) => insert(db, 'project_history', { project: id, action: 'update', by: me.id, at: now(), changes: changes })));
    }],
    ['GET', '/issues', (me, _, __, query) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return list(db, 'issues', query, ['project', 'status', 'assignee'], true, readIssue);
    }],
    ['GET', '/issues/:id', (me, id) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return readIssue(get(db, 'issues', id));
    }],
    ['POST', '/issues', (me, _, body) => {
      allow(me.role === 'admin' || me.role === 'member');
      const row = insert(db, 'issues', { body: '', status: 'open', priority: 'normal', createdAt: now(), updatedAt: now(), author: me.id, ...input(db, body, newIssue, true) });
      insert(db, 'issue_history', { issue: row['id'], action: 'create', by: me.id, at: now(), changes: {} });
      return readIssue(row);
    }],
    ['POST', '/issues/:id/start', (me, id) => {
      const row = get(db, 'issues', id);
      allow(me.role === 'admin' || me.role === 'member');
      if (!['open'].includes(row['status'] as string)) throw new Failure(409, 'wrong state');
      return readIssue(update(db, 'issues', row, { status: 'active' }, { updatedAt: now() }, (changes) => insert(db, 'issue_history', { issue: id, action: 'start', by: me.id, at: now(), changes: changes })));
    }],
    ['POST', '/issues/:id/finish', (me, id) => {
      const row = get(db, 'issues', id);
      allow(me.role === 'admin' || me.role === 'member');
      if (!['active'].includes(row['status'] as string)) throw new Failure(409, 'wrong state');
      return readIssue(update(db, 'issues', row, { status: 'done' }, { updatedAt: now() }, (changes) => insert(db, 'issue_history', { issue: id, action: 'finish', by: me.id, at: now(), changes: changes })));
    }],
    ['POST', '/issues/:id/reopen', (me, id) => {
      const row = get(db, 'issues', id);
      allow(me.role === 'admin' || me.role === 'member');
      if (!['active', 'done'].includes(row['status'] as string)) throw new Failure(409, 'wrong state');
      return readIssue(update(db, 'issues', row, { status: 'open' }, { updatedAt: now() }, (changes) => insert(db, 'issue_history', { issue: id, action: 'reopen', by: me.id, at: now(), changes: changes })));
    }],
    ['PATCH', '/issues/:id', (me, id, body) => {
      const row = get(db, 'issues', id);
      allow(me.role === 'admin' || row['author'] === me.id);
      return readIssue(update(db, 'issues', row, input(db, body, changeIssue, false), { updatedAt: now() }, (changes) => insert(db, 'issue_history', { issue: id, action: 'update', by: me.id, at: now(), changes: changes })));
    }],
    ['DELETE', '/issues/:id', (me, id) => {
      const row = get(db, 'issues', id);
      allow(me.role === 'admin' || row['author'] === me.id);
      update(db, 'issues', row, { deletedAt: now() }, {});
      insert(db, 'issue_history', { issue: id, action: 'delete', by: me.id, at: now(), changes: {} });
    }],
    ['POST', '/issues/:id/restore', (me, id) => {
      const row = get(db, 'issues', id, true);
      allow(me.role === 'admin' || row['author'] === me.id);
      insert(db, 'issue_history', { issue: id, action: 'restore', by: me.id, at: now(), changes: {} });
      return readIssue(update(db, 'issues', row, { deletedAt: null }, {}));
    }],
    ['GET', '/comments', (me, _, __, query) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return list(db, 'comments', query, ['issue'], false, readComment);
    }],
    ['GET', '/comments/:id', (me, id) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return readComment(get(db, 'comments', id));
    }],
    ['POST', '/comments', (me, _, body) => {
      allow(me.role === 'admin' || me.role === 'member');
      return readComment(insert(db, 'comments', { createdAt: now(), updatedAt: now(), author: me.id, ...input(db, body, newComment, true) }));
    }],
    ['PATCH', '/comments/:id', (me, id, body) => {
      const row = get(db, 'comments', id);
      allow(me.role === 'admin' || row['author'] === me.id);
      return readComment(update(db, 'comments', row, input(db, body, changeComment, false), { updatedAt: now() }));
    }],
    ['DELETE', '/comments/:id', (me, id) => {
      const row = get(db, 'comments', id);
      allow(me.role === 'admin' || row['author'] === me.id);
      remove(db, 'comments', id);
    }],
    ['GET', '/project-history', (me, _, __, query) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return list(db, 'project_history', query, ['project'], false, readProjectHistory);
    }],
    ['GET', '/project-history/:id', (me, id) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return readProjectHistory(get(db, 'project_history', id));
    }],
    ['GET', '/issue-history', (me, _, __, query) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return list(db, 'issue_history', query, ['issue'], false, readIssueHistory);
    }],
    ['GET', '/issue-history/:id', (me, id) => {
      allow(me.role === 'admin' || me.role === 'member' || me.role === 'guest');
      return readIssueHistory(get(db, 'issue_history', id));
    }],
  ];
  return serve(db, routes, identify);
}

export function client(send: Service, headers: Record<string, string> = {}) {
  const call = caller(send, headers);
  return {
    users: {
      list: (query?: UserQuery): Promise<Page<User>> => call('GET', `/users${toQuery(query)}`),
      get: (id: number): Promise<User> => call('GET', `/users/${id}`),
      create: (body: NewUser): Promise<User> => call('POST', '/users', body),
      update: (id: number, body: UserChanges): Promise<User> => call('PATCH', `/users/${id}`, body),
      delete: (id: number): Promise<void> => call('DELETE', `/users/${id}`),
    },
    projects: {
      list: (query?: ProjectQuery): Promise<Page<Project>> => call('GET', `/projects${toQuery(query)}`),
      get: (id: number): Promise<Project> => call('GET', `/projects/${id}`),
      create: (body: NewProject): Promise<Project> => call('POST', '/projects', body),
      delete: (id: number): Promise<void> => call('DELETE', `/projects/${id}`),
      update: (id: number, body: ProjectChanges): Promise<Project> => call('PATCH', `/projects/${id}`, body),
    },
    issues: {
      list: (query?: IssueQuery): Promise<Page<Issue>> => call('GET', `/issues${toQuery(query)}`),
      get: (id: number): Promise<Issue> => call('GET', `/issues/${id}`),
      create: (body: NewIssue): Promise<Issue> => call('POST', '/issues', body),
      start: (id: number): Promise<Issue> => call('POST', `/issues/${id}/start`),
      finish: (id: number): Promise<Issue> => call('POST', `/issues/${id}/finish`),
      reopen: (id: number): Promise<Issue> => call('POST', `/issues/${id}/reopen`),
      update: (id: number, body: IssueChanges): Promise<Issue> => call('PATCH', `/issues/${id}`, body),
      delete: (id: number): Promise<void> => call('DELETE', `/issues/${id}`),
      restore: (id: number): Promise<Issue> => call('POST', `/issues/${id}/restore`),
    },
    comments: {
      list: (query?: CommentQuery): Promise<Page<Comment>> => call('GET', `/comments${toQuery(query)}`),
      get: (id: number): Promise<Comment> => call('GET', `/comments/${id}`),
      create: (body: NewComment): Promise<Comment> => call('POST', '/comments', body),
      update: (id: number, body: CommentChanges): Promise<Comment> => call('PATCH', `/comments/${id}`, body),
      delete: (id: number): Promise<void> => call('DELETE', `/comments/${id}`),
    },
    projectHistory: {
      list: (query?: ProjectHistoryQuery): Promise<Page<ProjectHistory>> => call('GET', `/project-history${toQuery(query)}`),
      get: (id: number): Promise<ProjectHistory> => call('GET', `/project-history/${id}`),
    },
    issueHistory: {
      list: (query?: IssueHistoryQuery): Promise<Page<IssueHistory>> => call('GET', `/issue-history${toQuery(query)}`),
      get: (id: number): Promise<IssueHistory> => call('GET', `/issue-history/${id}`),
    },
  };
}
