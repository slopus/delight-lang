// Builds Delight as one program that needs nothing installed:
//
//   npm run binary                          for this computer, dist/delight
//   npm run binary -- darwin-arm64 ...      for others, dist/delight-<target>
//
// Bun compiles the TypeScript with its runtime; the DSL definitions and
// tree-sitter's generator are packed inside.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** Bun's names of the systems we build for. */
const TARGETS: Record<string, string> = {
  'linux-arm64': 'bun-linux-arm64',
  'linux-x64': 'bun-linux-x64-baseline',
  'darwin-arm64': 'bun-darwin-arm64',
  'darwin-x64': 'bun-darwin-x64',
  'win32-x64': 'bun-windows-x64-baseline',
};

const root = join(import.meta.dirname, '..');
const dist = join(root, 'dist');
const here = `${process.platform}-${process.arch}`;
const require = createRequire(import.meta.url);

/** What the toolkit reads at runtime, by path in the repository. */
function textFiles(): Record<string, string> {
  const definitions = readdirSync(join(root, 'dsl'), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(ohm|yaml)$/.test(f))
    .map((f) => `dsl/${f.replaceAll('\\', '/')}`);
  const paths = ['package.json', 'src/host.ohm', 'src/host.scm', ...definitions];
  return Object.fromEntries(paths.sort().map((p) => [p, readFileSync(join(root, p), 'utf8')]));
}

function build(target: string, name: string): void {
  const work = join(dist, `.build-${target}`);
  mkdirSync(work, { recursive: true });
  try {
    writeFileSync(
      join(work, 'assets.ts'),
      `import generator from '../../src/generator.wasm' with { type: 'file' };
import { embed } from '../../src/assets.ts';
embed({ text: ${JSON.stringify(textFiles())}, bytes: { 'src/generator.wasm': generator } });
`,
    );
    writeFileSync(join(work, 'delight.ts'), `import './assets.ts';\nimport '../../src/cli.ts';\n`);
    const bun = join(dirname(require.resolve('bun/package.json')), 'bin/bun.exe');
    const out = join(dist, target.startsWith('win32') ? `${name}.exe` : name);
    // The binary must not read a .env or bunfig.toml of the folder it runs in.
    const flags = ['--compile', '--minify', '--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig'];
    const args = ['build', ...flags, `--target=${TARGETS[target]!}`, `--outfile=${out}`, 'delight.ts'];
    const run = spawnSync(bun, args, { cwd: work, stdio: 'inherit' });
    if (run.status !== 0) throw new Error(`bun build failed for ${target}`);
  } finally {
    rmSync(work, { recursive: true });
  }
}

const targets = process.argv.slice(2);
for (const target of targets.length ? targets : [here]) {
  if (!TARGETS[target]) throw new Error(`unknown target ${target}; use ${Object.keys(TARGETS).join(', ')}`);
  build(target, targets.length ? `delight-${target}` : 'delight');
}
