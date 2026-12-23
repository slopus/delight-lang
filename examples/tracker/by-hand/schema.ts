export const schema = `
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'member', 'guest')),
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  lead INTEGER REFERENCES users,
  archived INTEGER NOT NULL,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);

CREATE TABLE project_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,
  action TEXT NOT NULL,
  by INTEGER NOT NULL REFERENCES users,
  at INTEGER NOT NULL,
  changes TEXT NOT NULL
);
CREATE INDEX project_history_project ON project_history (project);

CREATE TABLE issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project INTEGER NOT NULL REFERENCES projects ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'active', 'done')),
  priority TEXT NOT NULL CHECK (priority IN ('low', 'normal', 'high')),
  assignee INTEGER REFERENCES users,
  estimate INTEGER,
  author INTEGER NOT NULL REFERENCES users,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL,
  deletedAt INTEGER
);
CREATE INDEX issues_project_status ON issues (project, status);
CREATE INDEX issues_assignee ON issues (assignee);

CREATE TABLE issue_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue INTEGER NOT NULL REFERENCES issues ON DELETE CASCADE,
  action TEXT NOT NULL,
  by INTEGER NOT NULL REFERENCES users,
  at INTEGER NOT NULL,
  changes TEXT NOT NULL
);
CREATE INDEX issue_history_issue ON issue_history (issue);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue INTEGER NOT NULL REFERENCES issues ON DELETE CASCADE,
  body TEXT NOT NULL,
  author INTEGER NOT NULL REFERENCES users,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE INDEX comments_issue ON comments (issue);
`;
