// The generated tree-sitter grammars see the same tree as the Ohm grammars,
// colour every name, and are up to date in tree-sitter/.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { after, before, test } from 'node:test';

import type { Node } from 'ohm-js';

import { type Definition, loadDefinition } from '../src/definition.ts';
import { DefinitionError } from '../src/diagnostics.ts';
import { COLOURS } from '../src/highlight.ts';
import { highlightsSource, languageName, writeTreeSitter } from '../src/tree-sitter.ts';

const root = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const definitions = [loadDefinition(join(root, 'dsl/api')), loadDefinition(join(root, 'dsl/store'))];
/** The examples' own definitions, and their files. */
const examples = readdirSync(join(root, 'examples'), { recursive: true, encoding: 'utf8' }).sort();
const own = examples.filter((f) => f.endsWith('dsl.yaml')).map((f) => loadDefinition(join(root, 'examples', dirname(f))));

mkdirSync(join(root, '.context'), { recursive: true });
const temp = mkdtempSync(join(root, '.context/tree-sitter-'));
after(() => rmSync(temp, { recursive: true }));

/** tree-sitter's own program, to check what we generate; the toolkit does not need it. */
const CLI = createRequire(import.meta.url).resolve('tree-sitter-cli/cli.js');

function run(folder: string, ...args: string[]): string {
  const env = { ...process.env, TREE_SITTER_DIR: temp, XDG_CACHE_HOME: join(temp, 'cache'), NO_COLOR: '1' };
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: folder, env, encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, `tree-sitter ${args.join(' ')}\n${r.stdout.slice(0, 4000)}\n${r.stderr}`);
  return r.stdout;
}

/** The bodies of the blocks of a file, by keyword. */
function blocks(path: string): { keyword: string; body: string }[] {
  const source = read(path);
  // A block alone on its line has the rest of the file.
  const whole = /^(?!use |import )(\w+) \w+\n([\s\S]*)/m.exec(source);
  if (whole) return [{ keyword: whole[1]!, body: whole[2]! }];
  return [...source.matchAll(/^(\w+) \w+ \{\n([\s\S]*?)^\}/gm)].map((m) => ({ keyword: m[1]!, body: m[2]! }));
}

/** Every node of the Ohm parse that tree-sitter shows too, as `name line:byte`. */
function ohmNodes(d: Definition, src: string): string[] {
  const match = d.grammar.match(src, d.start);
  assert.ok(match.succeeded());
  const starts = [0, ...[...src.matchAll(/\n/g)].map((m) => m.index + 1)];
  const out: string[] = [];
  const visit = (node: Node) => {
    const name = node.ctorName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    if (d.syntax.rules.has(name)) {
      const at = node.source.startIdx;
      const row = starts.findLastIndex((s) => s <= at);
      out.push(`${name} ${row}:${Buffer.byteLength(src.slice(starts[row], at))}`);
    }
    // Ohm goes into tokens; tree-sitter only into those made of names.
    if (/^[a-z]/.test(node.ctorName) && d.syntax.rules.get(name)?.t === 'token') return;
    node.children.forEach(visit);
  };
  const semantics = d.grammar.createSemantics().addOperation<void>('nodes', {
    _nonterminal(this: Node) {
      visit(this);
    },
    _iter() {},
    _terminal() {},
  });
  semantics(match)['nodes']();
  return out.slice(1).sort();
}

const samples = (process.env['ALL_HAPPY']
  ? (['api', 'desktop'] as const).flatMap((dir) => readdirSync(join(root, 'happy', dir)).map((f) => `happy/${dir}/${f}`))
  : ['happy/api/common.delight', 'happy/api/network.delight', 'happy/api/tasks.delight', 'happy/desktop/feed.delight', 'happy/desktop/workspace.delight']
).concat(examples.filter((f) => f.endsWith('.delight')).map((f) => `examples/${f}`));

before(() => {
  writeTreeSitter(temp, [...definitions, ...own]);
  // A theme that has every colour a definition may use.
  const theme = Object.fromEntries(COLOURS.map((c) => [c, '#808080']));
  writeFileSync(join(temp, 'config.json'), JSON.stringify({ 'parser-directories': [], theme }));
});

test('the generated grammars see what the Ohm grammars see', () => {
  let count = 0;
  for (const path of samples) {
    assert.doesNotMatch(run(join(temp, 'delight'), 'parse', '-p', '.', join(root, path)), /ERROR|MISSING/, path);
    for (const { keyword, body } of blocks(path)) {
      const d = [...definitions, ...own].find((x) => basename(x.path) === keyword)!;
      const file = join(temp, 'block.txt');
      writeFileSync(file, body);
      const tree = run(join(temp, languageName(d.module)), 'parse', '-p', '.', file);
      const actual = [...tree.matchAll(/\((\w+) \[(\d+), (\d+)\]/g)].map((m) => `${m[1]} ${m[2]}:${m[3]}`);
      const nodes = actual.slice(1).filter((n) => !n.startsWith('comment '));
      const expected = ohmNodes(d, body);
      // `on success` reads as an event in editors: a name of several words wins over a keyword (docs/highlighting.md).
      const same = keyword === 'machine' ? (n: string) => !/^(on|success|failure|phrase) /.test(n) : () => true;
      assert.deepEqual(nodes.filter(same).sort(), expected.filter(same), `${path}: ${keyword}`);
      count += nodes.length;
    }
  }
  assert.ok(count > 5000);
});

test('everything in a file is coloured', () => {
  for (const path of samples) {
    const html = run(temp, 'highlight', '--html', '--layout', 'fragment', join(root, path));
    // Colours may be inside others, such as a name in a string.
    let rest = html;
    for (let before = ''; before !== rest; ) {
      before = rest;
      rest = rest.replace(/<span class=['"][^'"]+['"]>[^<]*<\/span>/g, '');
    }
    rest = rest.replace(/<[^>]*>/g, '');
    assert.equal(rest.trim(), '', path);
  }
});

test('code keeps its colours while it is typed', () => {
  const file = join(temp, 'typing.delight');
  writeFileSync(file, 'use "delight/store"\nstore app {\n  state a: Int = 1\n  lazy b: String from api.x.y { key: \n  state c: String = "op\n');
  const html = run(temp, 'highlight', '--html', '--layout', 'fragment', file);
  for (const word of ['store', 'state', 'lazy', 'from']) assert.match(html, new RegExp(`<span class='keyword'>${word}</span>`));
});

test('a block that is the rest of its file has the same colours', () => {
  const file = join(temp, 'whole.delight');
  const highlight = (source: string) => {
    writeFileSync(file, source);
    return run(temp, 'highlight', '--html', '--layout', 'fragment', file).match(/<span class='[^']*'>[^<]*<\/span>/g)!;
  };
  const body = '/// Doc.\nstate a: Int = 1\n\nstate b: [String] = [] { persist: true }\n';
  const whole = highlight(`use "delight/store"\n\nstore app\n\n${body}`);
  const braces = highlight(`use "delight/store"\n\nstore app {\n\n${body}}\n`);
  // The same but for the block's own braces.
  braces.splice(braces.findIndex((span) => span.includes('>{<')), 1);
  assert.deepEqual(whole, braces.slice(0, -1));
  assert.ok(whole.includes("<span class='keyword'>state</span>"), whole.join('\n'));
});

test("tree-sitter's own program makes the same of grammar.js", () => {
  for (const name of ['delight', 'delight_api', 'delight_store', 'acme_flags']) {
    const folder = join(temp, name);
    run(folder, 'generate', '-o', join(temp, 'theirs', name));
    for (const file of ['grammar.json', 'parser.c', 'tree_sitter/parser.h', 'tree_sitter/array.h', 'tree_sitter/alloc.h']) {
      const [ours, theirs] = [join(folder, 'src', file), join(temp, 'theirs', name, file)].map((f) => readFileSync(f, 'utf8'));
      if (file === 'grammar.json') assert.deepEqual(JSON.parse(ours!), JSON.parse(theirs!), name);
      else assert.equal(ours, theirs, `${name}: ${file}`);
    }
  }
});

test('tree-sitter/ is up to date', () => {
  const dir = join(temp, 'committed');
  writeTreeSitter(dir, definitions);
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8', withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name).slice(dir.length + 1));
  assert.ok(files.length > 10);
  for (const file of files) {
    assert.equal(read(`tree-sitter/${file}`), readFileSync(join(dir, file), 'utf8'), `${file}: run npm run generate`);
  }
});

test('a definition must colour its names, and only with what it has', () => {
  const dir = join(temp, 'definition');
  mkdirSync(dir);
  const load = (highlight: string) => {
    writeFileSync(join(dir, 'x.ohm'), 'X <: Base { X = Item*  Item = kw<"item"> ident "=" Value }');
    writeFileSync(join(dir, 'dsl.yaml'), `module: x\ngrammar: x.ohm\nstart: X\n${highlight}`);
    return loadDefinition(dir);
  };
  const fails = (highlight: string, message: RegExp) =>
    assert.throws(() => load(highlight), (e) => e instanceof DefinitionError && message.test(e.message), highlight);
  fails('', /`highlight` is missing/);
  fails('highlight: {}', /gives no colour to `\$1` of `Item`/);
  fails('highlight: { Item: { $1: red } }', /unknown colour `red`/);
  fails('highlight: { Item: { $1: variable, $2: type } }', /`\$2` of `Item`, which is no name or keyword/);
  fails('highlight: { Item: { $1: variable }, Nope: type }', /`Nope`, which the grammar has no rule for/);
  fails('highlight: { Item: { $1: [variable, type] } }', /end the list with a colour for the rest/);
  const { syntax } = load('highlight: { Item: { $1: [{ in: [a], as: constant }, variable] } }');
  assert.match(highlightsSource(syntax), /\(item child_1: \(name\) @variable\)\n {2}\(#not-any-of\? @variable "a"\)/);
});

test('a language without plain names still tells its keywords apart', () => {
  const dir = join(temp, 'nameless');
  mkdirSync(dir);
  writeFileSync(join(dir, 'y.ohm'), 'Y <: Base { Y = Item*  Item = kw<"item"> number }');
  writeFileSync(join(dir, 'dsl.yaml'), 'module: y\ngrammar: y.ohm\nstart: Y\nhighlight: {}\n');
  const out = join(temp, 'nameless-out');
  writeTreeSitter(out, [loadDefinition(dir)]);
  assert.match(readFileSync(join(out, 'y/grammar.js'), 'utf8'), /word: \(\$\) => \$\.name/);
});
