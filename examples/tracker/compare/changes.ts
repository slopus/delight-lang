// The same changes made to tracker.delight and to the service written by hand.

/** Replaces `from`, which is in the file once, with `to`. */
export type Edit = [file: string, from: string, to: string];

export interface Change {
  title: string;
  program: Edit[];
  byHand: Edit[];
}

const types = 'by-hand/types.ts';
const schema = 'by-hand/schema.ts';
const service = 'by-hand/service.ts';
const client = 'by-hand/client.ts';
const program = 'tracker.delight';

/** Puts `text` in front of `at`. */
const before = (file: string, at: string, text: string): Edit => [file, at, text + at];
const after = (file: string, at: string, text: string): Edit => [file, at, at + text];

export const changes: Record<string, Change> = {
  column: {
    title: 'A column: when an issue is due',
    program: [after(program, 'estimate: Int? range(1, 100)', '\n  due: Timestamp?')],
    byHand: [
      after(types, '  estimate?: number | null;', '\n  due?: number | null;'),
      after(schema, '  estimate INTEGER,', '\n  due INTEGER,'),
      after(service, "  estimate: row['estimate'] as number | null,", "\n  due: row['due'] as number | null,"),
      after(service, '  estimate: { rule: rules.int(1, 100), optional: true },', '\n  due: { rule: rules.int(), optional: true },'),
    ],
  },

  state: {
    title: 'A state: an active issue can be blocked',
    program: [
      [program, 'enum Status { open, active, done }', 'enum Status { open, active, blocked, done }'],
      after(program, 'finish: active -> done', '\n    block: active -> blocked\n    unblock: blocked -> active'),
      [program, 'start, finish, reopen: admin', 'start, finish, block, unblock, reopen: admin'],
    ],
    byHand: [
      [types, "'open' | 'active' | 'done'", "'open' | 'active' | 'blocked' | 'done'"],
      [schema, "'open', 'active', 'done'", "'open', 'active', 'blocked', 'done'"],
      after(
        service,
        "    ['POST', '/issues/:id/finish', move('finish', ['active'], 'done')],",
        "\n    ['POST', '/issues/:id/block', move('block', ['active'], 'blocked')],\n    ['POST', '/issues/:id/unblock', move('unblock', ['blocked'], 'active')],",
      ),
      after(client, "      finish: issue('finish'),", "\n      block: issue('block'),\n      unblock: issue('unblock'),"),
    ],
  },

  derive: {
    title: 'Behaviour: comments keep a history and have a trash',
    program: [[program, 'entity Comment with Stamped, Authored {', 'entity Comment with Stamped, Authored derive history, trash {']],
    byHand: [
      [types, 'export type Comment = NewComment & Stamped & { author: number };', 'export type Comment = NewComment & Stamped & { author: number; deletedAt: number | null };'],
      after(
        types,
        'export interface IssueHistoryQuery extends PageQuery {\n  issue?: number;\n}\n',
        'export type CommentHistory = Change & { comment: number };\nexport interface CommentHistoryQuery extends PageQuery {\n  comment?: number;\n}\n',
      ),
      [
        schema,
        '  createdAt INTEGER NOT NULL,\n  updatedAt INTEGER NOT NULL\n);\nCREATE INDEX comments_issue ON comments (issue);\n',
        `  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL,
  deletedAt INTEGER
);
CREATE INDEX comments_issue ON comments (issue);

CREATE TABLE comment_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  comment INTEGER NOT NULL REFERENCES comments ON DELETE CASCADE,
  action TEXT NOT NULL,
  by INTEGER NOT NULL REFERENCES users,
  at INTEGER NOT NULL,
  changes TEXT NOT NULL
);
CREATE INDEX comment_history_comment ON comment_history (comment);
`,
      ],
      [service, 'import type { Comment, Issue,', 'import type { Comment, CommentHistory, Issue,'],
      [
        service,
        "  updatedAt: row['updatedAt'] as number,\n});\n\nconst readChange",
        "  updatedAt: row['updatedAt'] as number,\n  deletedAt: row['deletedAt'] as number | null,\n});\n\nconst readChange",
      ],
      after(
        service,
        "issue: row['issue'] as number });",
        "\nconst readCommentHistory = (row: Row): CommentHistory => ({ ...readChange(row), comment: row['comment'] as number });",
      ),
      after(
        service,
        "    insert(db, 'issue_history', { issue, action, by: me.id, at: now(), changes });",
        "\n  const logComment = (me: Caller, comment: unknown, action: string, changes: Row = {}) =>\n    insert(db, 'comment_history', { comment, action, by: me.id, at: now(), changes });",
      ),
      [service, "list(db, 'comments', query, ['issue'], false, readComment)", "list(db, 'comments', query, ['issue'], true, readComment)"],
      [
        service,
        "      return readComment(insert(db, 'comments', { ...input(db, body, newComment, true), author: me.id, ...stamps() }));",
        "      const row = insert(db, 'comments', { ...input(db, body, newComment, true), author: me.id, ...stamps() });\n      logComment(me, row['id'], 'create');\n      return readComment(row);",
      ],
      [
        service,
        "      return readComment(update(db, 'comments', row, input(db, body, changeComment, false), touch()));",
        "      const values = input(db, body, changeComment, false);\n      return readComment(update(db, 'comments', row, values, touch(), (changes) => logComment(me, id, 'update', changes)));",
      ],
      [
        service,
        "      remove(db, 'comments', id);\n    }],\n",
        `      update(db, 'comments', row, { deletedAt: now() }, {});
      logComment(me, id, 'delete');
    }],
    ['POST', '/comments/:id/restore', (me, id) => {
      const row = get(db, 'comments', id, true);
      allow(admin(me) || row['author'] === me.id);
      logComment(me, id, 'restore');
      return readComment(update(db, 'comments', row, { deletedAt: null }, {}));
    }],
    ['GET', '/comment-history', (me, _, __, query) => {
      allow(anyone(me));
      return list(db, 'comment_history', query, ['comment'], false, readCommentHistory);
    }],
    ['GET', '/comment-history/:id', (me, id) => {
      allow(anyone(me));
      return readCommentHistory(get(db, 'comment_history', id));
    }],
`,
      ],
      [
        client,
        "    comments: writing<t.Comment, t.NewComment, t.CommentChanges, t.CommentQuery>('/comments'),",
        `    comments: {
      ...writing<t.Comment, t.NewComment, t.CommentChanges, t.CommentQuery>('/comments'),
      restore: (id: number): Promise<t.Comment> => call('POST', \`/comments/\${id}/restore\`),
    },
    commentHistory: reading<t.CommentHistory, t.CommentHistoryQuery>('/comment-history'),`,
      ],
    ],
  },

  entity: {
    title: 'An entity: labels of a project',
    program: [
      before(
        program,
        'entity Issue with',
        `entity Label with Stamped {
  project: Project fixed cascade
  name: String length(1, 40)
  color: String match("^#[0-9a-f]{6}$")

  index project

  allow read: admin | member | guest
  allow create, update, delete: admin | member
}

`,
      ),
    ],
    byHand: [
      before(
        types,
        'export interface NewIssue {',
        `export interface NewLabel {
  project: number;
  name: string;
  color: string;
}
export type LabelChanges = Partial<Omit<NewLabel, 'project'>>;
export type Label = NewLabel & Stamped;
export interface LabelQuery extends PageQuery {
  project?: number;
}

`,
      ),
      before(
        schema,
        'CREATE TABLE issues (',
        `CREATE TABLE labels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE INDEX labels_project ON labels (project);

`,
      ),
      [service, 'IssueHistory, Priority,', 'IssueHistory, Label, Priority,'],
      before(
        service,
        'const readIssue = (',
        `const readLabel = (row: Row): Label => ({
  id: row['id'] as number,
  project: row['project'] as number,
  name: row['name'] as string,
  color: row['color'] as string,
  createdAt: row['createdAt'] as number,
  updatedAt: row['updatedAt'] as number,
});

`,
      ),
      before(
        service,
        'const changeIssue = {',
        `const changeLabel = {
  name: { rule: rules.string(1, 40) },
  color: { rule: rules.string(0, Infinity, /^#[0-9a-f]{6}$/) },
};
const newLabel = { ...changeLabel, project: { rule: rules.int(), ref: 'projects' } };

`,
      ),
      before(
        service,
        "    ['GET', '/issues', (",
        `    ['GET', '/labels', (me, _, __, query) => {
      allow(anyone(me));
      return list(db, 'labels', query, ['project'], false, readLabel);
    }],
    ['GET', '/labels/:id', (me, id) => {
      allow(anyone(me));
      return readLabel(get(db, 'labels', id));
    }],
    ['POST', '/labels', (me, _, body) => {
      allow(staff(me));
      return readLabel(insert(db, 'labels', { ...input(db, body, newLabel, true), ...stamps() }));
    }],
    ['PATCH', '/labels/:id', (me, id, body) => {
      const row = get(db, 'labels', id);
      allow(staff(me));
      return readLabel(update(db, 'labels', row, input(db, body, changeLabel, false), touch()));
    }],
    ['DELETE', '/labels/:id', (me, id) => {
      get(db, 'labels', id);
      allow(staff(me));
      remove(db, 'labels', id);
    }],

`,
      ),
      before(client, '    issues: {', "    labels: writing<t.Label, t.NewLabel, t.LabelChanges, t.LabelQuery>('/labels'),\n"),
    ],
  },
};
