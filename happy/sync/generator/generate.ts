// node generator/generate.ts sync.delight generated/sync.ts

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
/** Names a program may use that TypeScript keeps for itself. */
const TAKEN = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'do', 'enum', 'export', 'extends', 'finally', 'function', 'import', 'new', 'super', 'switch', 'this', 'throw', 'try', 'typeof', 'void', 'while', 'with', 'yield', 'c', 'state', 'program', 'steps', 'resources', 'start', 'stop', 'key', 'found']);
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
const MARK = '\u0001';

interface Env {
  /** How state is read here, or null where it cannot be. */
  state: string | null;
  /** Whether state can be changed here. */
  changes: boolean;
  locals: Map<string, 'let' | 'var' | 'scope'>;
  scope: { name: string; table: string } | null;
}

export function generate(output: Output, dir: string): Generated {
  const errors = output.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) throw new ProgramError(errors.map((d) => `${d.file}:${d.range.start.line}: ${d.message}`).join('\n'));

  const types = new Types(output);
  const files = new Map<Node, string>();
  const nodes = output.blocks.filter((b) => b.module === 'happy/reducer').flatMap((b) => (b.ast as Node[]).map((n) => (files.set(n, b.file!), n)));
  const of = (...kinds: string[]) => nodes.filter((n) => kinds.includes(n['kind']));
  const sources = new Map<string, string>();
  let file = '';
  /** ` file:line` of a node, which ends the line it makes. */
  const place = (n: Node): string => {
    const source = sources.get(file) ?? readFileSync(join(dir, file), 'utf8');
    sources.set(file, source);
    return `${file}:${source.slice(0, metaOf(n)!.start).split('\n').length}`;
  };
  const mark = (n: Node) => `${MARK}${place(n)}${MARK}`;
  const fail = (n: Node, message: string): never => {
    throw new ProgramError(`${place(n)}: ${message}`);
  };

  const fields = new Map(of('state').flatMap((s) => s['fields'] as Node[]).map((f) => [f['name'] as string, f]));
  const resources = new Map(of('resource').map((r) => [r['name'] as string, r]));
  const named = new Map(nodes.filter((n) => typeof n['name'] === 'string').map((n) => [n['name'] as string, n]));
  const inState = (name: string) => fields.has(name) || resources.has(name);
  const tableType = (name: string, at: Node): string => {
    const r = resources.get(name);
    if (r) return storedType(r);
    const type = fields.get(name)?.['type'];
    return type?.kind === 'named' && type.name === 'Map' ? types.ts(type.args[1]) : fail(at, `\`${name}\` is not a Map`);
  };
  const items = (r: Node, kind: string) => (r['items'] as Node[]).filter((i) => i['kind'] === kind);
  function storedType(r: Node): string {
    const inside = items(r, 'nested').map((n) => quote(n['field']));
    return inside.length ? `Omit<${types.ts(r['type'])}, ${inside.join(' | ')}>` : types.ts(r['type']);
  }

  // ── Expressions

  const list = (nodes: Node[], env: Env) => nodes.map((n) => expr(n, env)).join(', ');

  function expr(n: Node, env: Env): string {
    switch (n['kind']) {
      case 'constant':
        return typeof n['value'] === 'string' ? quote(n['value']) : String(n['value']);
      case 'ref': {
        const name = n['name'] as string;
        if (env.locals.has(name)) return word(name);
        if (inState(name)) return env.state === null ? fail(n, `a \`fn\` cannot read \`${name}\`: give it as a parameter, or make it a \`view\``) : `${env.state}.${name}`;
        if (name === 'now') return env.changes ? 'c.now' : fail(n, '`now` is known only where state changes: give it as a parameter');
        return word(name);
      }
      case 'member':
        return `${expr(n['of'], env)}${n['op']}${n['name']}`;
      case 'index':
        return `${expr(n['of'], env)}[${expr(n['at'], env)}]`;
      case 'method':
        if (!METHODS.includes(n['name'])) fail(n, `there is no method \`${n['name']}\`; there are ${METHODS.join(', ')}`);
        return `${expr(n['of'], env)}${n['op']}${n['name']}(${list(n['args'], env)})`;
      case 'call': {
        const { name, args } = n as unknown as { name: string; args: Node[] };
        const target = named.get(name);
        if (name === 'keys' || name === 'values') return `Object.${name}(${list(args, env)})`;
        if (target?.['kind'] === 'view') {
          if (env.state === null) fail(n, `a \`fn\` cannot use the view \`${name}\``);
          return `${word(name)}(${[env.state, ...args.map((a) => expr(a, env))].join(', ')})`;
        }
        return `${word(name)}(${list(args, env)})`;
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
        return `(${expr(n['test'], env)} ? ${expr(n['then'], env)} : ${expr(n['else'], env)})`;
      case 'lambda': {
        const body = expr(n['body'], locally(env, [n['param']['name'], 'let']));
        return `(${word(n['param']['name'])}) => ${n['body']['kind'] === 'record' ? `(${body})` : body}`;
      }
      case 'items':
        return `[${list(n['items'], env)}]`;
      case 'record':
        return n['items'].length ? `{ ${list(n['items'], env)} }` : '{}';
      case 'spread':
        return `...${expr(n['of'], env)}`;
      case 'entry':
        return `${n['name']}: ${expr(n['value'], env)}`;
      case 'shorthand': {
        const value = expr(n['of'], env);
        return value === n['of']['name'] ? value : `${n['of']['name']}: ${value}`;
      }
    }
    throw new Error(`no expression ${n['kind']}`);
  }

  // ── Statements

  const locally = (env: Env, ...names: [string, 'let' | 'var' | 'scope'][]): Env => ({ ...env, locals: new Map([...env.locals, ...names]) });
  const table = (env: Env) => env.scope!.table;
  const again = (env: Env) => (env.scope ? [`${word(env.scope.name)} = c.state.${table(env)}[key] ?? ${word(env.scope.name)};`] : []);

  function block(n: Node, env: Env): string[] {
    let inner = env;
    const out: string[] = [];
    for (const s of n['body'] as Node[]) {
      const [first, ...rest] = statement(s, inner);
      out.push(`${first}${mark(s)}`, ...rest);
      if (s['kind'] === 'let' || s['kind'] === 'var') inner = locally(inner, [s['name'], s['kind']]);
    }
    return out;
  }
  const indent = (lines: string[]) => lines.map((l) => `  ${l}`);

  function changing(n: Node, env: Env): void {
    if (!env.changes) fail(n, 'state changes only in actions, events, steps, timers, and what a read or write does');
  }

  /** The value of `root` with what is at `path` in it replaced. */
  function replaced(root: string, path: Node[], env: Env, value: string | null): string {
    const [first, ...rest] = path as [Node, ...Node[]];
    const key = first['kind'] === 'member' ? quote(first['name']) : expr(first['at'], env);
    const inside = first['kind'] === 'member' ? `${root}.${first['name']}` : `${root}[${key}]`;
    if (rest.length) return `set(${root}, ${key}, ${replaced(inside, rest, env, value)})`;
    return value === null ? `omit(${root}, ${key})` : `set(${root}, ${key}, ${value})`;
  }

  function assign(n: Node, env: Env, value: string | null): string[] {
    const path: Node[] = [];
    let root = n['place'] as Node;
    for (; root['kind'] !== 'ref'; root = root['of']) path.unshift(root);
    const name = root['name'] as string;
    const local = env.locals.get(name);
    if (value === null && !path.length) fail(n, '`delete` takes an entry, such as `table[id]`');
    if (local === 'let') fail(n, `\`${name}\` does not change: declare it with \`var\``);
    const next = path.length ? replaced(local ? word(name) : `c.state.${name}`, path, env, value) : value!;
    if (local === 'scope') return [`${word(name)} = keep(c, ${quote(table(env))}, key, ${next});`];
    if (local) return [`${word(name)} = ${next};`];
    if (!inState(name)) fail(n, `\`${name}\` cannot be changed`);
    changing(n, env);
    if (resources.has(name)) fail(n, `\`${name}\` is a resource: use \`put\`, \`reset\` or \`reread\``);
    return [`c.state = set(c.state, ${quote(name)}, ${next});`, ...(env.scope?.table === name ? again(env) : [])];
  }

  function statement(n: Node, env: Env): string[] {
    switch (n['kind']) {
      case 'let': {
        const line = `const ${word(n['name'])}${n['type'] ? `: ${types.ts(n['type'])}` : ''} = ${bare(expr(n['value'], env))};`;
        return n['otherwise'] ? [line, `if (${word(n['name'])} == null) {`, ...indent(block(n['otherwise'], env)), '}'] : [line];
      }
      case 'var':
        return [`let ${word(n['name'])}: ${types.ts(n['type'])} = ${expr(n['value'], env)};`];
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
      case 'for': {
        const names = [n['first'], n['second']].filter(Boolean).map((p: Node) => p['name'] as string);
        const body = block(n['body'], locally(env, ...names.map((x): [string, 'let'] => [x, 'let'])));
        const over = names.length > 1 ? `[${names.map(word).join(', ')}] of Object.entries(${expr(n['in'], env)})` : `${word(names[0]!)} of ${expr(n['in'], env)}`;
        return [`for (const ${over}) {`, ...indent(body), '}'];
      }
      case 'return':
        return [n['value'] ? `return ${bare(expr(n['value'], env))};` : 'return;'];
      case 'assign':
        return assign(n, env, bare(expr(n['value'], env)));
      case 'delete':
        return assign(n, env, null);
      case 'start':
      case 'stop':
        changing(n, env);
        return [`${n['kind']}(c, ${quote(n['name'])}, [${list(n['args'], env)}]);`];
      case 'do':
        changing(n, env);
        return [`steps.${n['name']}(${['c', ...n['args'].map((a: Node) => expr(a, env))].join(', ')});`, ...again(env)];
      case 'put':
      case 'reset':
        changing(n, env);
        return [`${n['kind']}(c, resources.${n['table']}, ${expr(n['value'], env)} satisfies ${types.ts(resources.get(n['table'])!['type'])}${n['kind'] === 'reset' ? '[]' : ''});`];
      case 'again':
      case 'reread':
        changing(n, env);
        if (!items(resources.get(n['table'])!, 'readBy').length) fail(n, `\`${n['table']}\` has no \`read\``);
        return [`${n['kind'] === 'again' ? 'repeat' : 'start'}(c, ${quote(`read ${n['table']}`)}, [${expr(n['value'], env)}]);`];
    }
    throw new Error(`no statement ${n['kind']}`);
  }

  // ── Declarations

  const nowhere: Env = { state: null, changes: false, locals: new Map(), scope: null };
  const params = (n: Node) => (n['params'] as Node[]).map((p) => `${word(p['name'])}: ${types.ts(p['type'])}`);
  const withParams = (env: Env, ps: Node[]) => locally(env, ...ps.map((p): [string, 'let'] => [p['name'], 'let']));

  /** The body of what changes state; with `in table[key] as name`, only when that entry is there. */
  function body(n: Node, ps: Node[]): string[] {
    const env = withParams({ ...nowhere, state: 'c.state', changes: true }, ps);
    const scope = n['scope'] as Node | null;
    if (!scope) return block(n['body'], env);
    const type = tableType(scope['table'], scope);
    if (resources.has(scope['table'])) fail(scope, `\`${scope['table']}\` is a resource, which only its events change`);
    const name = scope['name'] as string;
    return [
      `const key = ${expr(scope['key'], env)};${mark(scope)}`,
      `const found = c.state.${scope['table']}[key];`,
      'if (!found) return;',
      `let ${word(name)}: ${type} = found;`,
      ...block(n['body'], { ...locally(env, [name, 'scope']), scope: { name, table: scope['table'] } }),
    ];
  }

  const doc = (n: Node) => (n['doc'] ? [`/** ${n['doc'].replace(/\n/g, ' ')} */`] : []);
  /** Makes the code of each node, in its own file. */
  const each = (ns: Node[], make: (n: Node) => string[]) => ns.flatMap((n) => ((file = files.get(n)!), make(n)));

  const consts = each(of('const'), (n) => [...doc(n), `const ${word(n['name'])} = ${expr(n['value'], nowhere)};${mark(n)}`]);
  const fns = each(of('fn'), (n) => [...doc(n), `function ${word(n['name'])}(${params(n).join(', ')}): ${types.ts(n['returns'])} {${mark(n)}`, ...indent(block(n['body'], withParams(nowhere, n['params']))), '}', '']);
  const views = each(of('view'), (n) => [
    ...doc(n),
    `export function ${word(n['name'])}(${['state: State', ...params(n)].join(', ')})${n['returns'] ? `: ${types.ts(n['returns'])}` : ''} {${mark(n)}`,
    ...indent(block(n['body'], withParams({ ...nowhere, state: 'state' }, n['params']))),
    '}',
    '',
  ]);
  const steps = each(of('step'), (n) => [...doc(n), `${n['name']}(${['c: Context', ...params(n)].join(', ')}): void {${mark(n)}`, ...indent(body(n, n['params'])), '},']);
  const actions = each(of('action'), (n) => {
    const names = n['params'].map((p: Node) => (word(p['name']) === p['name'] ? p['name'] : `${p['name']}: ${word(p['name'])}`));
    return [`${n['name']}(c: Context, ${names.length ? `{ ${names.join(', ')} }` : '_'}: Extract<Action, { type: ${quote(n['name'])} }>): void {${mark(n)}`, ...indent(body(n, n['params'])), '},'];
  });

  // Endpoints: a function that makes the request, and what it answers.
  const endpoints = new Map<string, string>();
  function endpoint(name: string): { call: string; returns: string } {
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
    return { call: node['name'], returns: answer ? types.ts(answer['type'], block) : 'undefined' };
  }

  const args: string[] = [];
  /** The resources that are put somewhere in `n`, with those nested in them. */
  const puts = (n: unknown): string => {
    const found = new Set<string>();
    const add = (table: string): void => {
      if (found.has(table)) return;
      found.add(table);
      for (const i of items(resources.get(table)!, 'nested')) add(i['table']);
    };
    const look = (x: unknown): void => {
      if (typeof x !== 'object' || x === null) return;
      const { kind, table } = x as Node;
      if (kind === 'put' || kind === 'reset') add(table);
      Object.values(x).forEach(look);
    };
    look(n);
    return `[${[...found].map(quote).join(', ')}]`;
  };
  const outcome = (n: Node, kind: 'done' | 'failed', type: string): string[] => {
    const o = n[kind] as Node | null;
    if (!o) return [];
    return [`${kind}(${['c: Context', `${word(o['param']['name'])}: ${type}`, ...params(n)].join(', ')}): void {${mark(o)}`, ...indent(body(o, [o['param'], ...n['params']])), '},'];
  };
  const work = each(of('read', 'write', 'timer'), (n) => {
    args.push(`${n['name']}: [${params(n).join(', ')}];`);
    const env = withParams(nowhere, n['params']);
    const given = params(n).join(', ');
    if (n['kind'] === 'timer') return [`${n['name']}: {`, `  kind: 'timer',`, `  puts: [],`, `  ms: (${given}) => ${expr(n['ms'], env)},${mark(n)}`, `  done(${['c: Context', '_: undefined', ...params(n)].join(', ')}): void {`, ...indent(indent(body(n, n['params']))), '  },', '},'];
    const { call, returns } = endpoint(n['request']['endpoint']);
    const { replay } = n as { replay?: Node };
    if (n['lane'] && !n['params'].some((p: Node) => p['name'] === n['lane'])) fail(n, `\`per ${n['lane']}\` is no parameter`);
    return [
      `${n['name']}: {`,
      `  kind: '${n['kind']}',`,
      `  puts: ${puts(n['done'])},`,
      `  request: (${given}) => ${call}({ ${list(n['request']['args'], env)} }),${mark(n['request'])}`,
      ...(n['lane'] ? [`  lane: (${given}) => ${word(n['lane'])},`] : []),
      ...(replay ? [replay['of'] ? `  replay: { table: ${quote(replay['of']['table'])}, key: (${given}) => ${expr(replay['of']['key'], env)} },` : `  replay: 'top',`] : []),
      ...indent(outcome(n, 'done', replay ? `${returns} & { cursor: string }` : returns)),
      ...indent(outcome(n, 'failed', 'Problem')),
      '},',
    ];
  });

  const handlers = new Map<string, string[]>();
  const payload = (name: string, n: Node) => {
    const { node, block } = types.find(name);
    return node['payload'] ? { type: node['type'] as string, ts: types.ts(node['payload'], block) } : fail(n, `\`${name}\` carries nothing`);
  };
  const handle = (type: string, lines: string[]) => handlers.set(type, [...(handlers.get(type) ?? []), ...lines]);
  const made = each(of('resource'), (r) => {
    const name = r['name'] as string;
    for (const i of r['items'] as Node[]) {
      const target = `resources.${name}`;
      if (['created', 'updated', 'removed'].includes(i['kind'])) {
        const { type, ts } = payload(i['event'], i);
        const change = { created: `put(c, ${target}, e.${i['field']})`, updated: `update(c, ${target}, e.${i['field']}, e)`, removed: `remove(c, ${target}, e.${i['field']})` }[i['kind'] as string];
        handle(type, [`{ resource: true, run: (c, e: ${ts}) => ${change} },${mark(i)}`]);
      }
      if (i['kind'] === 'readBy') {
        const { call, returns } = endpoint(i['endpoint']);
        const [param] = types.find(i['endpoint']).node['params'] as [Node];
        args.push(`${quote(`read ${name}`)}: [id: string];`);
        const then = i['then'] as Node | null;
        const p = then ? word(then['param']['name']) : 'r';
        work.push(
          `${quote(`read ${name}`)}: {`,
          `  kind: 'read',`,
          `  puts: ${puts({ kind: 'put', table: name })},`,
          `  request: (id: string) => ${call}({ ${param['name']}: id }),`,
          `  done(c: Context, ${p}: ${returns}): void {`,
          `    put(c, ${target}, ${p}.${i['field']});${mark(i)}`,
          ...(then ? indent(indent(body(then, [then['param']]))) : []),
          '  },',
          '},',
        );
      }
    }
    const [gap] = items(r, 'gap');
    return [
      `${name}: {`,
      `  table: ${quote(name)},`,
      `  nested: [${items(r, 'nested').map((n) => `[${quote(n['field'])}, () => resources.${n['table']}]`).join(', ')}],`,
      `  keep: [${items(r, 'keep').map((k) => quote(k['field'])).join(', ')}],`,
      `  outdate: (c) => outdate(c, program, ${quote(name)}),`,
      `  forget: (c, id) => ${items(r, 'readBy').length ? `forget(c, program, ${quote(`read ${name}`)}, id)` : '{}'},`,
      ...(items(r, 'readBy').length ? [`  read: (c, id) => start(c, ${quote(`read ${name}`)}, [id]),`] : []),
      ...(gap ? [`  gap(c, ${word(gap['param']['name'])}: ${storedType(r)}) {`, ...indent(indent(body(gap, [gap['param']]))), '  },'] : []),
      '},',
    ];
  });
  each(of('on'), (n) => {
    for (const name of n['events'] as string[]) {
      const { type, ts } = payload(name, n);
      const p = word(n['param']['name']);
      const scope = n['scope'] as Node | null;
      const env = withParams({ ...nowhere, state: 'c.state', changes: true }, [n['param']]);
      handle(type, [
        '{',
        ...(scope ? [`  table: ${quote(scope['table'])},`, `  key: (c, ${p}: ${ts}) => ${expr(scope['key'], env)},${mark(scope)}`] : []),
        `  run(c, ${p}: ${ts}) {${mark(n)}`,
        ...indent(indent(body(n, [n['param']]))),
        '  },',
        '},',
      ]);
    }
    return [];
  });

  const state = [...fields.values()];
  const initial = each(of('state'), (s) => (s['fields'] as Node[]).map((f) => `${f['name']}: ${expr(f['initial'], nowhere)},${mark(f)}`));
  const [after] = of('after');
  const stateType = [...state.flatMap((f) => [...doc(f), `${f['name']}: ${types.ts(f['type'])};`]), ...[...resources.values()].flatMap((r) => [...doc(r), `${r['name']}: Record<string, ${storedType(r)}>;`])];
  const actionType = of('action').map((a) => `  | { type: ${quote(a['name'])}${(a['params'] as Node[]).map((p) => `; ${p['name']}: ${types.ts(p['type'])}`).join('')} }`);

  const text = [
    `// Generated from ${output.files.at(-1)!.file}. Do not edit.`,
    '',
    `import { begin, type Context as ContextOf, end, forget, type Input as InputOf, keep, omit, outdate, type Problem, type Program, put, reduce as reduceWith, remove, repeat, type Request, reset, type Resource, set, type Snapshot as SnapshotOf, sorted, update, without, type Work as WorkOf } from '../generator/runtime.ts';`,
    '',
    types.declarations(),
    '',
    'export interface State {',
    ...indent(stateType),
    '}',
    '',
    'export type Action =',
    `${actionType.join('\n')};`,
    '',
    'type Context = ContextOf<State>;',
    'interface Work {',
    ...indent(args),
    '}',
    '',
    'const start = <K extends keyof Work>(c: Context, name: K, args: Work[K]) => begin(c, program, name, args);',
    'const stop = <K extends keyof Work>(c: Context, name: K, args: Work[K]) => end(c, program, name, args);',
    '',
    ...endpoints.values(),
    '',
    ...consts,
    '',
    ...fns,
    ...views,
    'const resources = {',
    ...indent(made),
    '} satisfies Record<string, Resource<State>> as Record<string, Resource<State>> & Record<' + ([...resources.keys()].map(quote).join(' | ') || 'never') + ', Resource<State>>;',
    '',
    'const steps = {',
    ...indent(steps),
    '};',
    '',
    'const program: Program<State> = {',
    '  initial: {',
    ...indent(indent([...initial, ...[...resources.keys()].map((r) => `${r}: {},`)])),
    '  },',
    `  after: ${after ? quote(after['cursor']) : 'null'},`,
    '  actions: {',
    ...indent(indent(actions)),
    '  },',
    '  events: {',
    ...indent(indent([...handlers].flatMap(([type, lines]) => [`${quote(type)}: [`, ...indent(lines), '],']))),
    '  },',
    '  work: {',
    ...indent(indent(work)),
    '  } satisfies Record<keyof Work, WorkOf<State>>,',
    '};',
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
    for (const folder of ['generated', 'generator']) mkdirSync(join(root, folder));
    cpSync(join(import.meta.dirname, 'runtime.ts'), join(root, 'generator/runtime.ts'));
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
