// The same tests for the code made from tracker.delight and for the same service written by hand.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { compile } from '../../src/index.ts';
import * as byHand from './by-hand/tracker.ts';
import { changes } from './compare/changes.ts';
import { changed, measure, readme, typecheck } from './compare/compare.ts';
import * as generated from './generated/tracker.ts';
import { generate } from './generator/generate.ts';
import { ModelError } from './generator/model.ts';
import type { Service } from './generator/runtime.ts';

const file = join(import.meta.dirname, 'tracker.delight');
const program = readFileSync(file, 'utf8');
const build = (source: string, ...rest: any[]) => generate(compile(source, { file }), ...rest);

/** A service with an admin (1), two members (2, 3) and a guest (4), and a clock that ticks. */
function start(code: typeof generated | typeof byHand) {
  const db = new DatabaseSync(':memory:');
  db.exec(code.schema);
  for (const [name, role] of [['ada', 'admin'], ['max', 'member'], ['mia', 'member'], ['gus', 'guest']] as const) {
    db.exec(`INSERT INTO users (name, email, role, createdAt, updatedAt) VALUES ('${name}', '${name}@x.y', '${role}', 0, 0)`);
  }
  let time = 100;
  const send: Service = code.service(db, (request) => {
    const id = Number(request.headers.get('user'));
    const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id) as { id: number; role: string } | undefined;
    return user ?? null;
  }, () => time++);
  // The two clients have the same shape; the generated one is the reference.
  const as = (id: number) => code.client(send, { user: String(id) }) as ReturnType<typeof generated.client>;
  return { send, ada: as(1), max: as(2), mia: as(3), gus: as(4), nobody: as(9) };
}

const fails = (run: Promise<unknown>, status: number, message: string, fields?: Record<string, string>) =>
  assert.rejects(run, (e: any) => {
    assert.deepEqual([e.status, e.message, e.fields], [status, message, fields]);
    return true;
  });

for (const [name, code] of [['generated', generated], ['by hand', byHand]] as const) {
  test(`${name}: create, read, change and delete`, async () => {
    const { ada, max } = start(code);
    const project = await ada.projects.create({ key: 'APP', name: 'App' });
    assert.deepEqual({ ...project, createdAt: 0, updatedAt: 0 }, { id: 1, key: 'APP', name: 'App', lead: null, archived: false, createdAt: 0, updatedAt: 0 });
    const issue = await max.issues.create({ project: 1, title: 'Crash', estimate: 5 });
    assert.deepEqual(
      { ...issue, createdAt: 0, updatedAt: 0 },
      { id: 1, project: 1, title: 'Crash', body: '', status: 'open', priority: 'normal', assignee: null, estimate: 5, author: 2, createdAt: 0, updatedAt: 0, deletedAt: null },
    );
    const changed = await max.issues.update(1, { priority: 'high', assignee: 3, estimate: null });
    assert.deepEqual([changed.priority, changed.assignee, changed.estimate], ['high', 3, null]);
    assert.equal(changed.createdAt, issue.createdAt);
    assert.ok(changed.updatedAt > issue.updatedAt);
    assert.deepEqual(await max.issues.get(1), changed);
    assert.equal((await ada.projects.update(1, { archived: true })).archived, true);
    // Nothing differs, so nothing is written.
    assert.deepEqual(await max.issues.update(1, { priority: 'high' }), changed);
    await ada.projects.delete(1);
    await fails(max.issues.get(1), 404, 'not found');
  });

  test(`${name}: what callers give is checked`, async () => {
    const { ada, max } = start(code);
    await ada.projects.create({ key: 'APP', name: 'App' });
    const issue = (body: object) => max.issues.create(body as any);
    await fails(issue({}), 400, 'invalid', { project: 'is required', title: 'is required' });
    await fails(issue({ project: 7, title: '', body: 3, priority: 'urgent', assignee: 9, estimate: 101 }), 400, 'invalid', {
      project: 'does not exist',
      title: 'has 1 to 200 characters',
      body: 'is not text',
      priority: 'is one of low, normal, high',
      assignee: 'does not exist',
      estimate: 'is 1 to 100',
    });
    const mine = { author: 1, status: 'done', createdAt: 1, updatedAt: 1, deletedAt: 1, colour: 'red' };
    await fails(issue({ project: 1, title: 'a', ...mine }), 400, 'invalid', Object.fromEntries(Object.keys(mine).map((k) => [k, 'cannot be set'])));
    await issue({ project: 1, title: 'a' });
    await fails(max.issues.update(1, { project: 1 } as any), 400, 'invalid', { project: 'cannot be set' });
    await fails(max.issues.update(1, { title: null } as any), 400, 'invalid', { title: 'is not text' });
    await fails(max.comments.create({ issue: 1, body: '' }), 400, 'invalid', { body: 'has 1 to 5000 characters' });
    await fails(ada.projects.create({ key: 'app', name: 'x', archived: 1 } as any), 400, 'invalid', { key: 'has the wrong form', archived: 'is not true or false' });
    await fails(ada.projects.create({ key: 'APP', name: 'x' }), 409, 'conflict', { key: 'is taken' });
    await fails(ada.projects.update(1, { key: 'NEW' } as any), 400, 'invalid', { key: 'cannot be set' });
    await fails(ada.users.create({ name: 'a', email: 'nope' }), 400, 'invalid', { email: 'has the wrong form' });
    await fails(ada.users.update(2, { email: 'mia@x.y' }), 409, 'conflict', { email: 'is taken' });
    assert.equal((await ada.users.create({ name: 'a', email: 'a@b' })).role, 'member');
  });

  test(`${name}: who may do what`, async () => {
    const { ada, max, mia, gus, nobody } = start(code);
    const no = (run: Promise<unknown>) => fails(run, 403, 'forbidden');
    await fails(nobody.users.list(), 401, 'not signed in');
    await no(max.projects.create({ key: 'APP', name: 'App' }));
    await ada.projects.create({ key: 'APP', name: 'App', lead: 3 });
    await no(max.projects.update(1, { name: 'x' }));
    await mia.projects.update(1, { name: 'Mine' });
    await no(mia.projects.delete(1));
    await no(gus.issues.create({ project: 1, title: 'a' }));
    await max.issues.create({ project: 1, title: 'a' });
    for (const them of [mia, gus]) {
      await no(them.issues.update(1, { title: 'b' }));
      await no(them.issues.delete(1));
    }
    await no(gus.issues.start(1));
    await no(gus.comments.create({ issue: 1, body: 'b' }));
    await max.comments.create({ issue: 1, body: 'b' });
    await no(mia.comments.update(1, { body: 'c' }));
    await no(mia.comments.delete(1));
    await no(max.users.create({ name: 'a', email: 'a@b' }));
    await no(max.users.update(2, { role: 'admin' }));
    await no(max.users.delete(3));
    for (const all of [gus.users, gus.projects, gus.issues, gus.comments, gus.issueHistory, gus.projectHistory]) await all.list();
    await ada.issues.update(1, { title: 'c' });
    await fails(ada.users.delete(2), 409, 'in use');
    await ada.users.delete(4);
  });

  test(`${name}: an issue moves only along its flow`, async () => {
    const { ada, max } = start(code);
    await ada.projects.create({ key: 'APP', name: 'App' });
    await max.issues.create({ project: 1, title: 'a' });
    const wrong = (run: Promise<unknown>) => fails(run, 409, 'wrong state');
    await wrong(max.issues.finish(1));
    await wrong(max.issues.reopen(1));
    assert.equal((await max.issues.start(1)).status, 'active');
    await wrong(max.issues.start(1));
    assert.equal((await max.issues.reopen(1)).status, 'open');
    await max.issues.start(1);
    assert.equal((await max.issues.finish(1)).status, 'done');
    assert.equal((await max.issues.reopen(1)).status, 'open');
  });

  test(`${name}: history and trash`, async () => {
    const { send, ada, max, mia } = start(code);
    await ada.projects.create({ key: 'APP', name: 'App' });
    await max.issues.create({ project: 1, title: 'a' });
    await ada.issues.update(1, { title: 'b' });
    await max.issues.start(1);
    await max.issues.delete(1);
    await fails(max.issues.get(1), 404, 'not found');
    assert.deepEqual((await max.issues.list()).items, []);
    await fails(max.comments.create({ issue: 1, body: 'b' }), 400, 'invalid', { issue: 'does not exist' });
    await fails(mia.issues.restore(1), 403, 'forbidden');
    assert.equal((await max.issues.restore(1)).deletedAt, null);
    await fails(max.issues.restore(1), 404, 'not found');
    assert.deepEqual((await max.issueHistory.list({ issue: 1 })).items.map((h) => [h.action, h.by, h.changes]), [
      ['create', 2, {}],
      ['update', 1, { title: { from: 'a', to: 'b' } }],
      ['start', 2, { status: { from: 'open', to: 'active' } }],
      ['delete', 2, {}],
      ['restore', 2, {}],
    ]);
    assert.equal((await max.issueHistory.get(1)).action, 'create');
    await ada.projects.update(1, { archived: true });
    assert.deepEqual((await max.projectHistory.list()).items.map((h) => h.action), ['create', 'update']);
    const write = await send(new Request('http://service/issue-history', { method: 'POST', body: '{}', headers: { user: '1' } }));
    assert.equal(write.status, 404);
  });

  test(`${name}: lists have filters and pages`, async () => {
    const { ada, max } = start(code);
    await ada.projects.create({ key: 'ONE', name: 'One' });
    await ada.projects.create({ key: 'TWO', name: 'Two' });
    for (let i = 0; i < 6; i++) await max.issues.create({ project: 1 + (i % 2), title: `${i}`, assignee: i < 2 ? 3 : null });
    await max.issues.start(1);
    const titles = async (query: object) => (await max.issues.list(query)).items.map((i) => i.title);
    assert.deepEqual(await titles({ project: 1 }), ['0', '2', '4']);
    assert.deepEqual(await titles({ project: 1, status: 'open' }), ['2', '4']);
    assert.deepEqual(await titles({ assignee: 3 }), ['0', '1']);
    const first = await max.issues.list({ limit: 4 });
    assert.deepEqual([first.items.length, first.next], [4, 4]);
    const last = await max.issues.list({ limit: 4, after: first.next! });
    assert.deepEqual([last.items.length, last.next], [2, null]);
    assert.equal((await ada.projects.list({ key: 'TWO' })).items[0]?.name, 'Two');
    await fails(max.issues.list({ title: 'a' } as any), 400, 'invalid', { title: 'cannot be filtered by' });
  });
}

test('the generated code is up to date', () => {
  assert.equal(readFileSync(join(import.meta.dirname, 'generated/tracker.ts'), 'utf8'), build(program), 'run npm run examples');
});

test('mistakes that need a whole entity are found by the generator', () => {
  const cases: [from: string, to: string, message: string][] = [
    ['admin | author\n}\n\nentity Comment', 'admin | autor\n}\n\nentity Comment', 'Issue.allow update: `autor` is neither a role nor a column with a User'],
    ['start: open', 'start: opn', 'Issue.flow.start: `opn` is not a Status'],
    ['finish: active -> done\n    reopen: active | done', 'finish: active -> done\n    reopen: active', 'Issue.flow: nothing leaves `done`'],
    ['create, start, finish', 'create, start', 'Issue.flow.finish: nobody is allowed to do it'],
    ['= normal', '= urgent', 'Issue.priority: "urgent" is not a Priority'],
    ['index assignee', 'index asignee', 'Issue.index: there is no column `asignee`'],
    ['estimate: Int?', 'estimate: String?', 'Issue.estimate: `range` is not for String'],
    ['derive history, trash', 'derive histroy', 'Issue: nothing derives `histroy`; there are history, trash'],
    ['body: String = ""', 'author: User\n  body: String = ""', 'Issue.with: a mixin has a column that the entity has too'],
  ];
  for (const [from, to, message] of cases) {
    assert.ok(program.includes(from), from);
    assert.throws(() => build(program.replace(from, to)), (e) => {
      assert.ok(e instanceof ModelError && e.message.includes(message), `${to}: ${(e as Error).message}`);
      return true;
    });
  }
  assert.throws(() => build(program.replace('lead: User?', 'lead: Usr?')), /tracker\.delight:\d+: `Usr` is not declared here; did you mean `User`\?/);
});

test('new ways to derive, and new targets, need no change to the generator', () => {
  // Every entity with this can be pinned, by whoever may read it.
  const code = build(program.replace('derive history, trash', 'derive history, trash, pins'), {
    pins: (entity: any, model: any) =>
      model.entities.push({
        name: `${entity.name}Pin`, doc: null, indexes: [['issue']], flow: null,
        columns: [
          { name: 'issue', type: { is: 'ref', name: entity.name }, optional: false, fixed: true, cascade: true },
          { name: 'user', type: { is: 'ref', name: 'User' }, optional: false, default: 'me' },
        ],
        allow: new Map([['read', entity.allow.get('read')], ['create', entity.allow.get('read')], ['delete', { roles: [], owners: ['user'] }]]),
      }),
  });
  assert.match(code, /CREATE TABLE issue_pins/);
  assert.match(code, /issuePins: \{\n\s+list:/);

  const roles = build(program, {}, (model: any) => model.entities.map((e: any) => `${e.name}: ${[...e.allow.keys()].join(' ')}`).join('\n'));
  assert.match(roles, /^User: read create update delete\nProject: read create delete update\n/);
});

test('each change does the same in both versions', async () => {
  const names = Object.keys(changes);
  const errors = await typecheck(Object.fromEntries(names.map((name) => [name, changed(name)])), async (dir) => {
    for (const path of ['by-hand/tracker.ts', 'generated/tracker.ts']) {
      const after = async (change: string) => {
        const people = start(await import(join(dir, change, path)));
        await people.ada.projects.create({ key: 'APP', name: 'App' });
        await people.max.issues.create({ project: 1, title: 'a' });
        await people.max.comments.create({ issue: 1, body: 'a' });
        return people as Record<keyof typeof people, any>;
      };

      const column = await after('column');
      assert.equal((await column.max.issues.get(1)).due, null);
      assert.equal((await column.max.issues.update(1, { due: 5 })).due, 5);
      await fails(column.max.issues.update(1, { due: 'soon' }), 400, 'invalid', { due: 'is not a whole number' });

      const state = await after('state');
      await fails(state.max.issues.block(1), 409, 'wrong state');
      await state.max.issues.start(1);
      assert.equal((await state.max.issues.block(1)).status, 'blocked');
      await fails(state.max.issues.finish(1), 409, 'wrong state');
      await fails(state.gus.issues.unblock(1), 403, 'forbidden');
      assert.equal((await state.max.issues.unblock(1)).status, 'active');

      const derive = await after('derive');
      await derive.max.comments.update(1, { body: 'b' });
      await derive.max.comments.delete(1);
      assert.deepEqual((await derive.max.comments.list()).items, []);
      await fails(derive.mia.comments.restore(1), 403, 'forbidden');
      assert.equal((await derive.max.comments.restore(1)).body, 'b');
      const history = (await derive.max.commentHistory.list({ comment: 1 })).items;
      assert.deepEqual(history.map((h: any) => h.action), ['create', 'update', 'delete', 'restore']);

      const entity = await after('entity');
      const label = { project: 1, name: 'bug', color: '#ff0000' };
      assert.equal((await entity.max.labels.create(label)).name, 'bug');
      await fails(entity.gus.labels.create(label), 403, 'forbidden');
      await fails(entity.max.labels.update(1, { color: 'red' }), 400, 'invalid', { color: 'has the wrong form' });
      assert.equal((await entity.max.labels.list({ project: 1 })).items.length, 1);
      await entity.max.labels.delete(1);
    }
  });
  assert.deepEqual(errors, Object.fromEntries(names.map((name) => [name, []])));
});

test('the numbers in README.md are up to date', async () => {
  assert.deepEqual(measure('// a\n\n/* b\n c */\nlet x = "a // b"; // c\n'), { lines: 1, tokens: 5 });
  assert.deepEqual(measure('`a\nb`'), { lines: 2, tokens: 4 });
  assert.equal(await readme(), readFileSync(join(import.meta.dirname, 'README.md'), 'utf8'), 'run npm run examples');
});
