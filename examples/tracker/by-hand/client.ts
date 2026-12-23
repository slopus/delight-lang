import { caller, type Page, type Service, toQuery } from '../generator/runtime.ts';
import type * as t from './types.ts';

export function client(send: Service, headers: Record<string, string> = {}) {
  const call = caller(send, headers);
  /** What every path can do; the rest is given with each. */
  const reading = <T, Query extends object>(path: string) => ({
    list: (query?: Query): Promise<Page<T>> => call('GET', `${path}${toQuery(query)}`),
    get: (id: number): Promise<T> => call('GET', `${path}/${id}`),
  });
  const writing = <T, New, Changes, Query extends object>(path: string) => ({
    ...reading<T, Query>(path),
    create: (body: New): Promise<T> => call('POST', path, body),
    update: (id: number, body: Changes): Promise<T> => call('PATCH', `${path}/${id}`, body),
    delete: (id: number): Promise<void> => call('DELETE', `${path}/${id}`),
  });
  const issue = (action: string) => (id: number): Promise<t.Issue> => call('POST', `/issues/${id}/${action}`);
  return {
    users: writing<t.User, t.NewUser, t.UserChanges, t.UserQuery>('/users'),
    projects: writing<t.Project, t.NewProject, t.ProjectChanges, t.ProjectQuery>('/projects'),
    issues: {
      ...writing<t.Issue, t.NewIssue, t.IssueChanges, t.IssueQuery>('/issues'),
      start: issue('start'),
      finish: issue('finish'),
      reopen: issue('reopen'),
      restore: issue('restore'),
    },
    comments: writing<t.Comment, t.NewComment, t.CommentChanges, t.CommentQuery>('/comments'),
    projectHistory: reading<t.ProjectHistory, t.ProjectHistoryQuery>('/project-history'),
    issueHistory: reading<t.IssueHistory, t.IssueHistoryQuery>('/issue-history'),
  };
}
