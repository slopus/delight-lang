export type Role = 'admin' | 'member' | 'guest';
export type Status = 'open' | 'active' | 'done';
export type Priority = 'low' | 'normal' | 'high';

interface Stamped {
  id: number;
  createdAt: number;
  updatedAt: number;
}

interface PageQuery {
  after?: number;
  limit?: number;
}

export interface NewUser {
  name: string;
  email: string;
  role?: Role;
}
export type UserChanges = Partial<NewUser>;
export type User = Required<NewUser> & Stamped;
export interface UserQuery extends PageQuery {
  email?: string;
}

export interface NewProject {
  key: string;
  name: string;
  lead?: number | null;
  archived?: boolean;
}
export type ProjectChanges = Partial<Omit<NewProject, 'key'>>;
export type Project = Required<NewProject> & Stamped;
export interface ProjectQuery extends PageQuery {
  key?: string;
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
export type Issue = Required<NewIssue> & Stamped & { status: Status; author: number; deletedAt: number | null };
export interface IssueQuery extends PageQuery {
  project?: number;
  status?: Status;
  assignee?: number;
}

export interface NewComment {
  issue: number;
  body: string;
}
export type CommentChanges = Partial<Omit<NewComment, 'issue'>>;
export type Comment = NewComment & Stamped & { author: number };
export interface CommentQuery extends PageQuery {
  issue?: number;
}

interface Change {
  id: number;
  action: string;
  by: number;
  at: number;
  changes: unknown;
}
export type ProjectHistory = Change & { project: number };
export interface ProjectHistoryQuery extends PageQuery {
  project?: number;
}
export type IssueHistory = Change & { issue: number };
export interface IssueHistoryQuery extends PageQuery {
  issue?: number;
}
