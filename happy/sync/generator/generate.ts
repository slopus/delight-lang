// node generator/generate.ts sync.delight generated/sync.ts
//
// Makes TypeScript that gives the library (../library) what a program declares. All of how it is
// done is in the library; here is only what goes where.

import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { compile, metaOf, type Output } from '../../../src/index.ts';
import { type Node, quote, Types } from './types.ts';

export class ProgramError extends Error {}

/** Code and, for each of its lines, where it comes from. */
export interface Generated {
  code: string;
  lines: (string | null)[];
}

/** What expressions may call on a value. None of it changes the value. */
const METHODS = ['at', 'concat', 'endsWith', 'every', 'filter', 'find', 'flatMap', 'includes', 'map', 'slice', 'some', 'startsWith', 'with'];
/** Names a program may use that mean something else in the code made of it. */
const TAKEN = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'do', 'enum', 'export', 'extends', 'finally', 'function', 'import', 'new', 'super', 'switch', 'this', 'throw', 'try', 'typeof', 'void', 'while', 'with', 'yield', 'c', 'state', 'program', 'resources', 'tables', 'start']);
/** What a timeline needs of each of its events. */
const FOLLOWED = ['started', 'boundary', 'finished', 'created', 'updated', 'partial', 'delta', 'deleted'];
/** An expression that stands alone needs no parentheses around it. */
const bare = (js: string): string => {
  let depth = 0;
  // What is in quotes has no part in it.
  for (const [i, ch] of [...js.replace(/'(?:\\.|[^'\\])*'/g, (s) => '_'.repeat(s.length))].entries()) {
    if (i === 0 && ch !== '(') return js;
    depth += ch === '(' ? 1 : ch === ')' ? -1 : 0;
    if (depth === 0) return i === js.length - 1 ? js.slice(1, -1) : js;
  }
  return js;
};
const word = (name: string) => (TAKEN.has(name) ? `${name}_` : name);
const upper = (name: string) => name[0]!.toUpperCase() + name.slice(1);
const indent = (lines: string[]) => lines.map((l) => (l ? `  ${l}` : l));
const MARK = '\u0001';

interface Env {
  /** How state is read here, or null where it cannot be. */
  state: string | null;
  /** What `now` is, or null where it is not known. */
  now: string | null;
  /** Whether state can be changed here. */
  changes: boolean;
  locals: Set<string>;
}
const NOWHERE: Env = { state: null, now: null, changes: false, locals: new Set() };
const CHANGING: Env = { state: 'c.state', now: 'c.now', changes: true, locals: new Set() };
const given = (env: Env, ...params: (Node | string)[]): Env => ({ ...env, locals: new Set([...env.locals, ...params.map((p) => (typeof p === 'string' ? p : (p['name'] as string)))]) });

export function generate(output: Output, dir: string): Generated {
  const errors = output.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) throw new ProgramError(errors.map((d) => `${d.file}:${d.range.start.line}: ${d.message}`).join('\n'));

  const types = new Types(output);
  const files = new Map<Node, string>();
  const nodes = output.blocks.filter((b) => b.module === 'happy/reducer').flatMap((b) => (b.ast as Node[]).map((n) => (files.set(n, b.file!), n)));
  const of = (kind: string) => nodes.filter((n) => n['kind'] === kind);
  const sources = new Map<string, string>();
  let file = '';
  const place = (n: Node): string => {
    const source = sources.get(file) ?? readFileSync(join(dir, file), 'utf8');
    sources.set(file, source);
    return `${file}:${source.slice(0, metaOf(n)!.start).split('\n').length}`;
  };
  /** Ends a line of code, and says which line of the program it comes from. */
  const mark = (n: Node) => `${MARK}${place(n)}${MARK}`;
  const fail = (n: Node, message: string): never => {
    throw new ProgramError(`${place(n)}: ${message}`);
  };
  /** Makes the code of each declaration, in its own file. */
  const each = (kind: string, make: (n: Node) => string[]) => of(kind).flatMap((n) => ((file = files.get(n)!), make(n)));
  const doc = (n: Node) => (n['doc'] ? [`/** ${n['doc'].replace(/\n/g, ' ')} */`] : []);
  const items = (n: Node, kind: string) => (n['items'] as Node[]).filter((i) => i['kind'] === kind);
  /** The one item of a kind, which must be there. */
  const one = (n: Node, kind: string): Node => {
    const [first, second] = items(n, kind);
    if (second) fail(second, `there is one \`${kind}\` already`);
    return first ?? fail(n, `there is no \`${kind}\` in it`);
  };

  const byName = (kind: string) => new Map(of(kind).map((n) => [n['name'] as string, n]));
  const fields = new Map(of('state').flatMap((s) => s['fields'] as Node[]).map((f) => [f['name'] as string, f]));
  const [values, tables, resources, openeds, views] = ['value', 'table', 'resource', 'opened', 'view'].map(byName) as [Map<string, Node>, Map<string, Node>, Map<string, Node>, Map<string, Node>, Map<string, Node>];
  const inState = (name: string) => [fields, values, tables, resources, openeds].some((m) => m.has(name));
  if (of('feed').length !== 1) throw new ProgramError(`a program has one \`feed\`, and this has ${of('feed').length}`);
  if (openeds.size > 1) throw new ProgramError('a program has at most one `opened`');

  // ── Expressions

  const list = (nodes: Node[], env: Env) => nodes.map((n) => expr(n, env)).join(', ');

  function expr(n: Node, env: Env): string {
    switch (n['kind']) {
      case 'constant':
        return typeof n['value'] === 'string' ? quote(n['value']) : String(n['value']);
      case 'ref': {
        const name = n['name'] as string;
        if (env.locals.has(name)) return word(name);
        if (inState(name)) return env.state === null ? fail(n, `the state cannot be read here, so there is no \`${name}\``) : `${env.state}.${name}`;
        if (name === 'now') return env.now ?? fail(n, '`now` is not known here');
        return fail(n, `\`${name}\` is not a name that is known here`);
      }
      case 'member':
        return `${expr(n['of'], env)}${n['op']}${n['name']}`;
      case 'index':
        return `${expr(n['of'], env)}[${expr(n['at'], env)}]`;
      case 'method':
        if (!METHODS.includes(n['name'])) fail(n, `there is no method \`${n['name']}\`; there are ${METHODS.join(', ')}`);
        return `${expr(n['of'], env)}${n['op']}${n['name']}(${list(n['args'], env)})`;
      case 'call': {
        const name = n['name'] as string;
        const args = (n['args'] as Node[]).map((a) => bare(expr(a, env)));
        if (name === 'keys' || name === 'values') return `Object.${name}(${args.join(', ')})`;
        if (views.has(name)) args.unshift(env.state ?? fail(n, `the state cannot be read here, so \`${name}\` cannot be used`));
        return `${word(name)}(${args.join(', ')})`;
      }
      case 'minus':
        return `-${expr(n['of'], env)}`;
      case 'not':
        return `!${expr(n['of'], env)}`;
      case 'binary': {
        const { op, left, right } = n as unknown as { op: string; left: Node; right: Node };
        const none = [left, right].some((x) => x['kind'] === 'constant' && x['value'] === null);
        const js = ({ or: '||', and: '&&', '==': none ? '==' : '===', '!=': none ? '!=' : '!==' } as Record<string, string>)[op] ?? op;
        return `(${expr(left, env)} ${js} ${expr(right, env)})`;
      }
      case 'choose':
        return `(${bare(expr(n['test'], env))} ? ${expr(n['then'], env)} : ${expr(n['else'], env)})`;
      case 'lambda':
        return lambda(n, env);
      case 'items':
        return `[${list(n['items'], env)}]`;
      case 'record':
        return n['items'].length ? `{ ${list(n['items'], env)} }` : '{}';
      case 'spread':
        return `...${expr(n['of'], env)}`;
      case 'entry':
        return `${n['name']}: ${bare(expr(n['value'], env))}`;
      case 'shorthand': {
        const value = expr(n['of'], env);
        return value === n['of']['name'] ? value : `${n['of']['name']}: ${value}`;
      }
    }
    throw new Error(`no expression ${n['kind']}`);
  }

  const lambda = (n: Node, env: Env) => `(${word(n['param']['name'])}) => ${result(n['body'], given(env, n['param']))}`;
  /** An expression after `=>`. */
  const result = (n: Node, env: Env) => (n['kind'] === 'record' ? `(${expr(n, env)})` : bare(expr(n, env)));

  // ── Statements

  function block(n: Node, env: Env): string[] {
    let inner = env;
    return (n['body'] as Node[]).flatMap((s) => {
      const [first, ...rest] = statement(s, inner);
      if (s['kind'] === 'let') inner = given(inner, s);
      return [`${first}${mark(s)}`, ...rest];
    });
  }

  function statement(n: Node, env: Env): string[] {
    const name = n['name'] as string;
    switch (n['kind']) {
      case 'let':
        return [`const ${word(name)}${n['type'] ? `: ${types.ts(n['type'])}` : ''} = ${bare(expr(n['value'], env))};`];
      case 'if': {
        const out = [`if (${bare(expr(n['test'], env))}) {`, ...indent(block(n['then'], env))];
        const other = n['else'] as Node | null;
        if (!other) return [...out, '}'];
        if (other['kind'] === 'if') {
          const [first, ...rest] = statement(other, env);
          return [...out, `} else ${first}${mark(other)}`, ...rest];
        }
        return [...out, '} else {', ...indent(block(other, env)), '}'];
      }
      case 'return':
        return [n['value'] ? `return ${bare(expr(n['value'], env))};` : 'return;'];
      case 'assign':
        if (!env.changes) fail(n, 'a `view` changes nothing');
        if (!fields.has(name)) fail(n, inState(name) ? `\`${name}\` changes only by what it declares` : `\`${name}\` cannot be changed`);
        return [`c.state = set(c.state, ${quote(name)}, ${bare(expr(n['value'], env))});`];
      case 'start':
        if (!env.changes) fail(n, 'a `view` starts nothing');
        return [`start(c, ${quote(name)}, [${list(n['args'], env)}]);`];
    }
    throw new Error(`no statement ${n['kind']}`);
  }

  // ── What declarations share

  const params = (n: Node) => (n['params'] as Node[]).map((p) => `${word(p['name'])}: ${types.ts(p['type'])}`);
  /** The parameters of a function that gets an action. */
  const destructured = (names: string[]) => `{ ${names.map((p) => (word(p) === p ? p : `${p}: ${word(p)}`)).join(', ')} }`;

  // Endpoints: a function that makes the request, and what it answers.
  const endpoints = new Map<string, string>();
  function endpoint(name: string): { call: string; returns: string; cursor: boolean } {
    const { node, block } = types.find(name);
    const all = node['params'] as Node[];
    let inBody: Node[] = [];
    if (node['body']) {
      const type = node['body']['kind'] === 'named' ? types.find(node['body']['name'].includes('.') ? node['body']['name'] : `${block}.${node['body']['name']}`) : null;
      inBody = (type ? type.node['fields'] : node['body']['fields']) as Node[];
      const home = type ? type.block : block;
      endpoints.set(name, make([...types.fields(all, block), ...types.fields(inBody, home)]));
    } else endpoints.set(name, make(types.fields(all, block)));
    function make(input: string[]): string {
      const path = `\`${node['path'].replace(/\{(\w+)\}/g, (_: string, p: string) => `\${encodeURIComponent(a.${p})}`)}\``;
      const pick = (ps: Node[]) => `{ ${ps.map((p) => `${p['name']}: a.${p['name']}`).join(', ')} }`;
      const query = all.filter((p) => p['in'] === 'query');
      return `const ${node['name']} = (a: { ${input.join(' ')} }): Request => ({ method: ${quote(node['method'])}, path: ${path}, query: ${query.length ? pick(query) : '{}'}, body: ${inBody.length ? pick(inBody) : 'undefined'} });`;
    }
    const answer = (node['returns'] as Node[]).find((r) => r['type']);
    const fields = answer ? types.fieldsOf(answer['type'], block) : [];
    return { call: node['name'], returns: answer ? types.ts(answer['type'], block) : 'undefined', cursor: fields.includes('cursor') };
  }

  const request = (n: Node, env: Env) => `${endpoint(n['endpoint']).call}({ ${list(n['args'], env)} })`;
  const payload = (name: string) => {
    const { node, block } = types.find(name);
    return { type: quote(node['type']), node: node['payload'] as Node, block, ts: node['payload'] ? types.ts(node['payload'], block) : '{}' };
  };
  /** `(e: Payload) => e.field` of an event. */
  const taken = (event: string, code: string) => `(e: ${payload(event).ts}) => ${code}`;

  /** What `read` needs to know when its request starts: every type that `start` checks. */
  const args: string[] = [];

  /** Puts what an answer has where it belongs. */
  function answer(r: string, fills: Node[], inside: Node | null, whole: boolean): string[] {
    const own = new Map(inside ? openedFields(inside).map((f) => [f['name'] as string, f]) : []);
    const timeline = inside && one(inside, 'timeline')['name'];
    const key = inside && word(inside['key']['name']);
    return fills.map((f) => {
      const { target, from } = f as unknown as { target: string; from: string };
      const value = `${r}.${from}`;
      const code = ((): string => {
        if (own.has(target)) return `${inside!['name']}.fill(c, ${key}, { ${target}: ${value} });`;
        if (target === timeline) return `${inside!['name']}.waiting(c, ${key}, ${value});`;
        if (resources.has(target)) return whole ? `reset(c, resources.${target}, ${value} ?? []);` : `put(c, resources.${target}, ${value});`;
        if (tables.has(target)) return whole ? `refill(c, tables.${target}, ${value} ?? []);` : fail(f, `only the \`feed\` fills the table \`${target}\``);
        if (fields.has(target) || values.has(target)) return `c.state = set(c.state, ${quote(target)}, ${value} ?? null);`;
        return fail(f, `there is no \`${target}\` to put it in`);
      })();
      return `${code}${mark(f)}`;
    });
  }
  /** The resources an answer has, with those nested in them. */
  function puts(targets: string[]): string {
    const found = new Set<string>();
    const add = (table: string): void => {
      if (!resources.has(table) || found.has(table)) return;
      found.add(table);
      for (const i of items(resources.get(table)!, 'nested')) add(i['table']);
    };
    targets.forEach(add);
    return `[${[...found].map(quote).join(', ')}]`;
  }
  const filled = (nodes: Node[]) => nodes.filter((n) => n['kind'] === 'fill');
  const targets = (nodes: Node[]) => puts(filled(nodes).map((n) => n['target']));
  const done = (nodes: Node[], env: Env) => {
    const [d, second] = nodes.filter((n) => n['kind'] === 'done');
    if (second) fail(second, 'there is one `done` already');
    return d ? ['{', ...indent([...(d['param']['name'] === 'r' ? [] : [`const ${word(d['param']['name'])} = r;`]), ...block(d['body'], given(env, d['param']))]), '}'] : [];
  };

  // ── The parts

  /** Every part of the program, by the name of what declares it. */
  const parts: string[] = [];
  const add = (lines: string[]) => (parts.push(...lines), []);

  const feeds = each('feed', (n) => {
    const { returns, cursor } = endpoint(n['request']['endpoint']);
    if (!cursor) fail(n, 'what a `feed` reads must say the `cursor` it is from');
    args.push(`${n['name']}: [];`);
    return [
      `feed<State>(${quote(n['name'])}, {`,
      `  request: () => ${request(n['request'], NOWHERE)},${mark(n)}`,
      `  puts: ${targets(n['items'])},`,
      `  draining: [${items(n, 'draining').map((d) => payload(d['event']).type).join(', ')}],`,
      `  done(c, r: ${returns}) {`,
      ...indent(indent(answer('r', filled(n['items']), null, true))),
      '  },',
      '}),',
    ];
  });

  const singles = each('value', (n) => {
    const { returns } = endpoint(n['request']['endpoint']);
    return [`value<State>(${quote(n['name'])}, { request: () => ${request(n['request'], NOWHERE)}, of: (r: ${returns}): ${types.ts(n['type'])} => r.${n['name']}, on: [${payload(n['event']).type}] }),${mark(n)}`];
  });

  const storedType = (r: Node): string => {
    const inside = items(r, 'nested').map((n) => quote(n['field']));
    return inside.length ? `Omit<${types.ts(r['type'])}, ${inside.join(' | ')}>` : types.ts(r['type']);
  };
  const things = each('resource', (r) => {
    const name = r['name'] as string;
    const T = types.ts(r['type']);
    const on = (kind: string, result: string) => {
      const lines = items(r, kind).map((i) => `  [${payload(i['event']).type}, (e: ${payload(i['event']).ts}): ${result} => e.${i['field']}],${mark(i)}`);
      return lines.length ? [`${kind}: [`, ...lines, '],'] : [];
    };
    add([`resource<State>(resources.${name}, {`, ...indent([...on('created', T), ...on('updated', 'string'), ...on('removed', 'string')]), '}),']);
    const [read] = items(r, 'readBy');
    const [missed] = items(r, 'missed');
    const beside = of('table').flatMap((t) => items(t, 'beside').map((b) => ({ ...b, name: t['name'], type: t['type'] }) as Node)).find((b) => b['table'] === name);
    if (read) args.push(`${quote(`read ${name}`)}: [id: string];`);
    if (beside && !read) fail(r, `\`${beside['name']}\` is beside \`${name}\`, which has no \`read\``);
    const nested = items(r, 'nested');
    const kept = items(r, 'keep');
    for (const i of [...nested, ...kept]) if (!types.fieldsOf(r['type'], null).includes(i['field'])) fail(i, `a ${T} has no \`${i['field']}\``);
    return [
      `${name}: {`,
      `  table: ${quote(name)},`,
      ...(nested.length ? [`  nested: [${nested.map((i) => `[${quote(i['field'])}, () => resources.${i['table']}!]`).join(', ')}],`] : []),
      ...(kept.length ? [`  keep: [${kept.map((k) => quote(k['field'])).join(', ')}],`] : []),
      ...(read
        ? [
            '  read: {',
            `    request: (id) => ${endpoint(read['endpoint']).call}({ ${types.find(read['endpoint']).node['params'][0]['name']}: id }),`,
            `    puts: ${puts([name])},`,
            `    value: (r: ${endpoint(read['endpoint']).returns}): ${T} => r.${read['field']},${mark(read)}`,
            ...(beside ? [`    beside: { table: ${quote(beside['name'])}, of: (r: ${endpoint(read['endpoint']).returns}): ${types.ts(beside['type'])} | null | undefined => r.${beside['field']} },`] : []),
            '  },',
          ]
        : []),
      ...(missed ? [`  gap: (c, held: ${T}) => start(c, ${quote(missed['name'])}, [held.${missed['field']}]),${mark(missed)}`] : []),
      '},',
    ];
  });

  const keyed = each('table', (t) => {
    const { name, by } = t as unknown as { name: string; by: string };
    const T = types.ts(t['type']);
    const inValue = types.fieldsOf(t['type'], null).includes(by);
    const key = (i: Node) => `(e: ${payload(i['event']).ts}): string => e.${inValue ? `${i['field']}.` : ''}${by}`;
    const [newest] = items(t, 'newest');
    const [beside] = items(t, 'beside');
    const at = files.get(resources.get(beside?.['table'])!);
    add([
      `table<State>(tables.${name}, {`,
      '  updated: [',
      ...items(t, 'updated').map((i) => `    [${payload(i['event']).type}, ${key(i)}, (e: ${payload(i['event']).ts}): ${T} => e.${i['field']}],${mark(i)}`),
      '  ],',
      '  removed: [',
      ...items(t, 'removed').map((i) => `    [${payload(i['event']).type}, ${key(i)}],${mark(i)}`),
      // Gone with what it is beside.
      ...(at ? items(resources.get(beside!['table'])!, 'removed').map((i) => `    [${payload(i['event']).type}, (e: ${payload(i['event']).ts}): string => e.${i['field']}],`) : []),
      '  ],',
      ...(newest ? [`  newest: (value: ${T}): number => value.${newest['field']},${mark(newest)}`] : []),
      ...(beside ? [`  beside: ${quote(beside['table'])},`] : []),
      '}),',
    ]);
    return [`${name}: { table: ${quote(name)}, key: (value${inValue ? `: ${T}` : ''}) => value.${by} },${mark(t)}`];
  });

  const reads = each('read', (n) => {
    const { returns, cursor } = endpoint(n['request']['endpoint']);
    args.push(`${n['name']}: [${params(n).join(', ')}];`);
    const env = given(NOWHERE, ...n['params']);
    return [
      `${n['name']}: {`,
      `  kind: 'read',`,
      `  puts: ${targets(n['answer'])},`,
      ...(cursor ? [`  replay: 'top',`] : []),
      `  request: (${params(n).join(', ')}) => ${request(n['request'], env)},${mark(n)}`,
      `  done(${['c: Context', `r: ${returns}`, ...params(n)].join(', ')}) {`,
      ...indent(indent([...answer('r', filled(n['answer']), null, false), ...done(n['answer'], given(CHANGING, ...n['params']))])),
      '  },',
      '},',
    ];
  });

  // ── What a view opens

  function openedFields(n: Node): Node[] {
    return [...items(n, 'field'), ...items(n, 'saved').map((s) => s['field'] as Node)];
  }
  const openedType = (n: Node) => {
    const t = one(n, 'timeline');
    return { F: `${upper(n['name'])}Fields`, M: types.ts(t['message']), R: types.ts(t['run']) };
  };
  const actionTypes: string[] = [];
  const action = (name: string, key: string, ps: Node[]) => void actionTypes.push(`{ type: ${quote(name)}; ${[`${key}: string`, ...ps.map((p) => `${p['name']}: ${types.ts(p['type'])}`)].join('; ')} }`);

  const conversations = each('opened', (n) => {
    const key = n['key']['name'] as string;
    const id = word(key);
    const env = given(NOWHERE, key);
    const own = openedFields(n);
    const t = one(n, 'timeline');
    const { F, M, R } = openedType(n);
    const above = resources.get(n['table'])!;
    const happened = (kind: string) => items(above, kind).map((i) => payload(i['event']).type).join(', ');
    actionTypes.push(`OpenedAction<${quote(key)}>`);

    const sourced = (kind: string) => own.filter((f) => f['source']?.['kind'] === kind);
    const follow = new Map(items(t, 'follow').map((f) => [f['what'] as string, f]));
    const rules = new Map(items(t, 'rule').map((f) => [f['what'] as string, f]));
    const absent = [...FOLLOWED.filter((w) => !follow.has(w)), ...['streams', 'running', 'resting'].filter((w) => !rules.has(w))];
    if (absent.length) fail(t, `a \`timeline\` also needs ${absent.map((w) => `\`${w}\``).join(', ')}`);
    const pages = one(t, 'pages');
    const before = word(pages['param']['name']);
    args.push(`${pages['name']}: [${id}: string, ${before}?: string];`);

    const reading = items(n, 'readIn').flatMap((r) => {
      const { returns, cursor } = endpoint(r['request']['endpoint']);
      args.push(`${r['name']}: [${id}: string];`);
      return [
        `${r['name']}: {`,
        `  request: (${id}) => ${request(r['request'], env)},${mark(r)}`,
        `  puts: ${targets(r['answer'])},`,
        `  replay: ${cursor},`,
        `  waiting: ${filled(r['answer']).some((f) => f['target'] === t['name'])},`,
        `  done(c, r: ${returns}, ${id}) {`,
        ...indent(indent([...answer('r', filled(r['answer']), n, false), ...done(r['answer'], given(CHANGING, key))])),
        '  },',
        '},',
      ];
    });

    const sends = items(t, 'send').flatMap((s) => {
      const ps = s['params'] as Node[];
      action(s['name'], key, ps);
      const names = ps.map((p) => word(p['name']));
      const typed = params(s).join(', ');
      return [
        `sends: {`,
        `  action: ${quote(s['name'])},`,
        `  name: ${quote(s['write'])},`,
        `  args: (${destructured(ps.map((p) => p['name']))}: Extract<Action, { type: ${quote(s['name'])} }>) => [${names.join(', ')}],`,
        `  message: (now, ${typed}): ${M} => ${result(s['message'], given({ ...NOWHERE, now: 'now' }, ...ps))},${mark(s['message'])}`,
        `  request: (${id}, ${typed}) => ${request(s['request'], given(env, ...ps))},${mark(s['request'])}`,
        '},',
      ];
    });
    const saved = items(n, 'saved').flatMap((s) => {
      const f = s['field'] as Node;
      const { typed, save } = s as unknown as { typed: Node; save: Node };
      const p = typed['param'] as Node;
      const T = types.ts(f['type']);
      const { returns } = endpoint(save['request']['endpoint']);
      action(typed['name'], key, [p]);
      return [
        'saved: {',
        `  field: ${quote(f['name'])},`,
        `  action: ${quote(typed['name'])},`,
        `  typed: (now, ${destructured([p['name']])}: Extract<Action, { type: ${quote(typed['name'])} }>): ${T} => ${result(typed['value'], given({ ...NOWHERE, now: 'now' }, p))},${mark(typed)}`,
        `  after: ${save['after']},`,
        `  name: ${quote(save['name'])},`,
        `  request: (${id}, ${word(f['name'])}: ${T}) => ${request(save['request'], given(env, f))},${mark(save)}`,
        `  value: (r: ${returns}): ${T} => r.${f['name']},`,
        '},',
      ];
    });
    for (const s of ['saved', 'send']) if (items(s === 'saved' ? n : t, s).length > 1) fail(n, `there can be one \`${s === 'saved' ? s : 'action'}\` like this in it`);

    parts.push(`${n['name']}.part,`);
    return [
      `const ${n['name']}: Opened<State, ${F}, ${M}> = opened<State, ${F}, ${M}, ${R}>({`,
      ...indent([
        `table: ${quote(n['name'])},`,
        `key: ${quote(key)},`,
        `of: resources.${n['table']},`,
        `removed: [${happened('removed')}],`,
        `changed: [${happened('updated')}],`,
        'fields: {',
        ...own.map((f) => `  ${f['name']}: ${bare(expr(f['initial'], NOWHERE))},${mark(f)}`),
        '},',
        'from: [',
        ...sourced('from').map((f) => `  [${quote(f['name'])}, ${payload(f['source']['event']).type}, (e: ${payload(f['source']['event']).ts} & { ${key}: string }): ${types.ts(f['type'])} => e.${f['name']}],${mark(f)}`),
        '],',
        'latest: {',
        ...sourced('latest').map((f) => `  ${f['name']}: ${lambda(f['source']['of'], NOWHERE)},${mark(f)}`),
        '},',
        'reads: {',
        ...indent(reading),
        '},',
        `pages: { name: ${quote(pages['name'])}, request: (${id}, ${before}) => ${request(pages['request'], given(env, pages['param']))} },${mark(pages)}`,
        'events: {',
        ...[...follow].map(([what, f]) => `  ${what}: [${payload(f['event']).type}, ${taken(f['event'], 'e')}],${mark(f)}`),
        '},',
        ...[...rules].map(([what, r]) => `${what}: ${what === 'resting' ? `(${word(r['test']['param']['name'])}: ${storedType(above)}) => ${result(r['test']['body'], given(NOWHERE, r['test']['param']))}` : lambda(r['test'], NOWHERE)},${mark(r)}`),
        `accepted: ${items(t, 'accepted').length ? expr(one(t, 'accepted')['changes'], NOWHERE) : '{}'},`,
        ...sends,
        ...saved,
      ]),
      '});',
      '',
      ...doc(t),
      `export const ${t['name']} = (state: State, ${id}: string): Held<${M}>[] => ${n['name']}.shown(state, ${id});`,
      '',
    ];
  });

  // ── The program's own code

  const handlers = each('on', (n) => {
    const { type, ts } = payload(n['event']);
    const p = n['param'] as Node;
    return [`[${type}, {`, `  run(c, ${word(p['name'])}: ${ts}) {${mark(n)}`, ...indent(indent(block(n['body'], given(CHANGING, p)))), '  },', '}],'];
  });
  const seen = each('view', (n) => [
    ...doc(n),
    `export function ${word(n['name'])}(${['state: State', ...params(n)].join(', ')})${n['returns'] ? `: ${types.ts(n['returns'])}` : ''} {${mark(n)}`,
    ...indent(block(n['body'], given({ ...NOWHERE, state: 'state' }, ...n['params']))),
    '}',
    '',
  ]);
  const initial = each('state', (s) => (s['fields'] as Node[]).map((f) => `${f['name']}: ${bare(expr(f['initial'], NOWHERE))},${mark(f)}`));
  const stateType = [
    ...[...fields.values()].flatMap((f) => [...doc(f), `${f['name']}: ${types.ts(f['type'])};`]),
    ...[...values.values()].flatMap((v) => [...doc(v), `${v['name']}: ${types.ts(v['type'])} | null;`]),
    ...[...tables.values()].flatMap((t) => [...doc(t), `${t['name']}: Record<string, ${types.ts(t['type'])}>;`]),
    ...[...resources.values()].flatMap((r) => [...doc(r), `${r['name']}: Record<string, ${storedType(r)}>;`]),
    ...[...openeds.values()].flatMap((o) => [...doc(o), `${o['name']}: Record<string, Entry<${openedType(o).F}, ${openedType(o).M}, ${openedType(o).R}>>;`]),
  ];
  const openedTypes = [...openeds.values()].flatMap((o) => [`export interface ${openedType(o).F} {`, ...indent(openedFields(o).flatMap((f) => [...doc(f), `${f['name']}: ${types.ts(f['type'])};`])), '}', '']);

  const text = [
    `// Generated from ${output.files.at(-1)!.file}. Do not edit.`,
    '',
    `import { feed, type Feed, type FeedAction, value } from '../library/feed.ts';`,
    `import { type Entry, opened, type Opened, type OpenedAction } from '../library/opened.ts';`,
    `import { put, refill, reset, resource, type Resource, table, type Table } from '../library/resources.ts';`,
    `import { assemble, begin, type Context as ContextOf, type Input as InputOf, reduce as reduceWith, type Request, set, type Snapshot as SnapshotOf, sorted } from '../library/runtime.ts';`,
    `import type { Held } from '../library/streamed.ts';`,
    '',
    types.declarations(),
    '',
    ...openedTypes,
    'export interface State extends Feed {',
    ...indent(stateType),
    '}',
    '',
    'export type Action =',
    ...['FeedAction', ...actionTypes].map((a, i, all) => `  | ${a}${i === all.length - 1 ? ';' : ''}`),
    '',
    'type Context = ContextOf<State>;',
    'interface Work {',
    ...indent(args),
    '}',
    'const start = <K extends keyof Work>(c: Context, name: K, args: Work[K]) => begin(c, name, args);',
    '',
    ...endpoints.values(),
    '',
    `const resources = {`,
    ...indent(things),
    `} satisfies Record<string, Resource> as Record<${[...resources.keys()].map(quote).join(' | ') || 'never'}, Resource>;`,
    '',
    'const tables = {',
    ...indent(keyed),
    '} satisfies Record<string, Table>;',
    '',
    ...conversations,
    ...seen,
    'const program = assemble<State>(',
    ...indent([
      ...feeds,
      ...singles,
      ...parts,
      '{',
      ...indent([...(initial.length ? ['initial: {', ...indent(initial), '},'] : []), ...(reads.length ? ['work: {', ...indent(reads), '},'] : []), ...(handlers.length ? ['events: [', ...indent(handlers), '],'] : [])]),
      '},',
    ]),
    ');',
    '',
    'export type Input = InputOf<Action>;',
    'export type Snapshot = SnapshotOf<State>;',
    'export const initial: Snapshot = { state: program.initial, running: {} };',
    '/** The next state, and what to do: read, write or wait. */',
    'export const reduce = (before: Snapshot, input: Input, now: number) => reduceWith(program, before, input, now);',
    '',
  ].join('\n').split('\n');
  const lines = text.map((l) => new RegExp(`${MARK}(.*?)${MARK}`).exec(l)?.[1] ?? null);
  return { code: text.map((l) => l.replace(new RegExp(`${MARK}.*?${MARK}`, 'g'), '')).join('\n'), lines };
}

/** What the type checker finds, each at the line of the program it comes from. */
export function typecheck({ code, lines }: Generated): string[] {
  const repository = join(import.meta.dirname, '../../..');
  mkdirSync(join(repository, '.context'), { recursive: true });
  const root = mkdtempSync(join(repository, '.context/reducer-'));
  try {
    mkdirSync(join(root, 'generated'));
    cpSync(join(import.meta.dirname, '../library'), join(root, 'library'), { recursive: true });
    writeFileSync(join(root, 'generated/program.ts'), code);
    writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ extends: '../../tsconfig.json', include: ['.'] }));
    const run = spawnSync(process.execPath, [join(repository, 'node_modules/typescript/bin/tsc'), '-p', root, '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
    if (run.error) throw run.error;
    return [...run.stdout.matchAll(/^(\S+)\((\d+),\d+\): error TS\d+: (.*)$/gm)].map(([, file, at, message]) => {
      // A statement may make several lines; the first has its place.
      for (let i = Number(at) - 1; file!.endsWith('program.ts') && i >= 0; i--) if (lines[i]) return `${lines[i]}: ${message}`;
      return `${file}:${at}: ${message}`;
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [from, to] = process.argv.slice(2) as [string, string];
  try {
    const generated = generate(compile(readFileSync(from, 'utf8'), { file: from }), dirname(resolve(from)));
    const problems = typecheck(generated);
    if (process.env['KEEP']) writeFileSync(to, generated.code);
    if (problems.length) throw new ProgramError(problems.join('\n'));
    writeFileSync(to, generated.code);
  } catch (e) {
    if (!(e instanceof ProgramError)) throw e;
    console.error(e.message);
    process.exitCode = 1;
  }
}
